<!-- snapshot: https://wikidocs.net/498643
     fetched: 2026-12-08 (KST) via headed Chrome after Cloudflare challenge
     title: 테슬라 리얼리티뷰 따라하기, chapter 498643 -->

실습 환경과 측정 방법
처음 만난 오류 두 가지
1단계: DiT 정밀도 — 반정밀도가 더 느렸다
2단계: torch.compile과 CUDA 그래프
3단계: TensorRT FP16
4단계: INT8 — 이 크기에서는 속도 이득을 관찰하지 못했다
5단계: VAE 디코더 — 병목의 이동과 TAESD
6단계: 인코더 DINOv2-S
softmax 근사 — 차량용 칩을 위한 정확도 실험
합치기: 청크 전체 지연
04장 DrivingForward에 반정밀도 적용
정리

[검증] PyTorch 2.5.1(CUDA 12.4) · TensorRT 10.7 · torchao 0.9 · TAESD · DrivingForward 5d0a2c7 · RTX 3090 24GB 실측 기준

본문의 핵심 개념을 정리한 생성 일러스트입니다. 차량·장면·생성 결과의 모습은 설명용 예시입니다.

05-6에서 완성한 생성 파이프라인(DINOv2-S 인코더 → Video DiT → VAE 복원)은 빈 RTX 3090에서 4프레임 청크 하나에 111.9ms가 걸렸습니다(05-6의 단계별 합계, MeanFlow NFE 2, 256×144). 이 책의 4프레임 청크로 초당 36장을 만들려면 청크당 111.1ms 안에 끝내야 하므로, 그 계산 예산에 겨우 닿는 수준입니다. 보도된 리얼리티뷰의 36fps(재생률)와 같은 조건은 아닙니다. 이 절에서는 반정밀도, torch.compile, TensorRT, INT8, 경량 디코더, softmax 근사를 단계별로 적용하고 속도와 화질을 함께 잽니다. 빨라졌는데 화면이 달라졌다면 최적화가 아니기 때문입니다.

실습 환경과 측정 방법

05장 이미지 위에 컴파일러, ONNX, TensorRT, torchao만 더한 이미지를 씁니다.

docker build -t orv/genvideo-opt:1.0 docker/genvideo-opt
docker run --rm --gpus device=0 -u $(id -u):$(id -g) -e HOME=/tmp -e USER=orv \
  -v ~/hf_cache:/hf_cache -v $PWD:/work -w /work orv/genvideo-opt:1.0 \
  python optimization/opt_bench.py --ckpt outputs/05-5/mf_s/ckpt.pt --nfe 2 \
  --parts dit --out outputs/07-1/bench.json


--parts에 dit, trt8, attn, vae, enc, e2e를 하나씩 넣어 단계별로 돌립니다. 측정 조건은 모두 같습니다.

속도: 예열 10회 뒤 100회 반복해 P50(중앙값)과 P95(100번 중 느린 쪽 5번을 뺀 최댓값)를 잽니다. 다른 작업이 없는 GPU 한 장, 배치 1. NFE는 생성 한 번에 신경망을 부르는 횟수입니다
화질: CARLA 테스트 맵 2개에서 뽑은 청크 100개(400프레임)의 PSNR과 LPIPS. 정답 문맥을 주는 05-4의 청크 평가와 같습니다
일치도: 같은 잡음에서 bf16 기준 출력과의 PSNR. 40dB를 넘으면 눈으로 구분하기 어렵습니다
처음 만난 오류 두 가지
증상	원인	해결
AutoImageProcessor를 import할 수 없다는 오류	torchao 0.7에 transformers 4.57이 찾는 Float8WeightOnlyConfig가 없음	torchao 0.9로 고정
getpwuid()가 uid를 찾지 못한다는 KeyError	컨테이너에 호스트 사용자 계정이 없어 torch.compile의 캐시 경로 계산이 실패	docker run에 USER 환경변수(-e USER=orv) 추가
1단계: DiT 정밀도 — 반정밀도가 더 느렸다
DiT (NFE 2, 청크 하나)	P50	P95	PSNR / LPIPS	기준 일치도
fp32	41.4ms	43.5ms	21.51 / 0.299	50.7dB
tf32	40.0ms	40.4ms	21.51 / 0.299	50.7dB
bf16 자동 혼합 (05장 기준)	57.2ms	57.3ms	21.50 / 0.299	기준
fp16 자동 혼합	58.2ms	60.5ms	21.51 / 0.299	50.7dB

예상과 반대로 fp32가 bf16보다 28% 빨랐습니다. 이 DiT는 폭 384, 12층짜리 작은 모델이고 입력도 6프레임 × 4×18×32 잠재뿐입니다. 이런 작은 모델에서는 GPU가 계산하는 시간보다 파이썬이 커널을 하나씩 내려보내는 시간이 더 길기 쉽습니다(프로파일러로 직접 확인하지는 않았으므로 가장 그럴듯한 해석입니다). 자동 혼합 정밀도는 연산마다 형 변환 커널을 끼워 넣으므로, 계산이 줄어드는 이득보다 커널 수가 늘어나는 손해가 큽니다. 정밀도와 무관하게 화질은 0.01dB 안에서 같았습니다.

2단계: torch.compile과 CUDA 그래프

커널 실행 비용이 병목이라면 커널 수를 줄이거나 한꺼번에 내려보내야 합니다.

import torch

def compile_dit(model, mode="reduce-overhead"):
    # default: 연산을 묶어 커널 수를 줄인다
    # reduce-overhead: 그 커널들을 CUDA 그래프로 녹화해 한 번에 실행
    return torch.compile(model, mode=mode, fullgraph=True)

DiT (bf16)	P50	P95	컴파일 시간	기준 일치도
컴파일 없음	57.2ms	57.3ms	-	기준
compile (default, 커널 융합)	25.4ms	25.9ms	32초	50.0dB
compile (reduce-overhead, CUDA 그래프)	7.0ms	7.0ms	24초	50.0dB

CUDA 그래프는 커널 수백 개의 실행 순서를 한 번 녹화해 두고 매번 통째로 재생합니다. 파이썬 비용이 사라지자 8.2배 빨라졌고 P95도 P50과 같아졌습니다. 대신 입력 모양이 고정되어야 하고, 샘플링 루프에서 이전 출력 버퍼를 덮어쓰므로 걸음마다 torch.compiler.cudagraph_mark_step_begin()을 불러야 합니다.

3단계: TensorRT FP16

ONNX로 내보낸 뒤 TensorRT가 FP16 커널을 골라 엔진을 만듭니다. 예제의 TRTModule은 엔진을 만들고 torch 텐서 주소를 그대로 넘겨 실행합니다.

import tensorrt as trt

def build_engine(onnx_path, engine_path):
    logger = trt.Logger(trt.Logger.WARNING)
    builder = trt.Builder(logger)
    net = builder.create_network(0)
    parser = trt.OnnxParser(net, logger)
    parser.parse(open(onnx_path, "rb").read())
    cfg = builder.create_builder_config()
    cfg.set_flag(trt.BuilderFlag.FP16)
    open(engine_path, "wb").write(builder.build_serialized_network(net, cfg))

DiT	P50	P95	빌드 시간	PSNR / LPIPS	기준 일치도
compile + CUDA 그래프	7.0ms	7.0ms	24초	21.51 / 0.299	50.0dB
TensorRT FP16	4.5ms	4.5ms	38초	21.51 / 0.299	50.1dB

TensorRT는 어텐션과 정규화를 더 공격적으로 합치고, 엔진 실행 자체가 C++에서 이뤄집니다. 05장 기준 57.2ms에서 12.7배 줄었습니다.

4단계: INT8 — 이 크기에서는 속도 이득을 관찰하지 못했다

테슬라 AI4 같은 차량용 칩은 INT8 연산에 강합니다(01-4). RTX 3090에서 두 방식으로 흉내 냈습니다.

DiT	컴파일 없음 P50	compile P50	PSNR / LPIPS	기준 일치도
bf16 (비교)	57.2ms	25.4ms	21.50 / 0.299	기준
torchao 가중치만 INT8 (W8A16)	80.3ms	30.9ms	21.50 / 0.299	43.9dB
torchao 가중치·활성값 INT8 (W8A8 동적)	439.0ms	25.2ms	21.47 / 0.303	39.2dB
TensorRT INT8 (엔트로피 보정, 입력 100개)	4.51ms (엔진)	-	21.51 / 0.299	50.1dB

TensorRT INT8은 실제 샘플링 중 DiT가 받는 입력 100개로 각 텐서의 값 범위를 재는 보정(calibration)을 거칩니다. 엔진 빌드에 324초가 걸렸지만 지연(4.51ms)과 출력이 FP16 엔진과 소수점까지 같았습니다. TensorRT는 층마다 INT8과 FP16 중 빠른 커널을 고르므로, 이 크기에서는 INT8 커널이 거의 선택되지 않은 것으로 보입니다(층별 선택 결과는 확인하지 않았습니다).

INT8은 큰 행렬 곱이 메모리 대역폭에 묶일 때 효과가 큽니다. 이 DiT의 가중치는 수십 MB뿐이라 이미 캐시와 대역폭에 여유가 있고, 동적 양자화는 매번 활성값의 축척을 계산하는 커널이 더 붙습니다. 화질 손실은 작았지만(LPIPS +0.004), 작은 모델에서는 INT8보다 커널 실행 비용 줄이기가 먼저입니다.

5단계: VAE 디코더 — 병목의 이동과 TAESD

DiT가 수 ms로 줄면 SD VAE 디코더(4,950만 파라미터)가 가장 비싼 단계가 됩니다. 05-6에서 예고한 경량 디코더로 TAESD(파라미터 122만 개)를 썼습니다. 01-4에서 언급한 TAEHV는 Wan·HunyuanVideo 잠재 공간용이고, 이 책의 DiT는 SD VAE 잠재를 쓰므로 같은 저자가 만든 SD용 경량 디코더인 TAESD가 짝입니다. TAESD는 0.18215배 축척된 잠재를 그대로 받습니다.

디코더 (4프레임, GPU→CPU 복사 포함)	P50	P95	정답 잠재 복원 PSNR / LPIPS	생성 결과 PSNR / LPIPS
SD VAE fp16 (05장 기준)	40.2ms	40.7ms	27.18 / 0.056	21.50 / 0.299
SD VAE fp16 + compile	35.4ms	36.1ms	27.18 / 0.056	21.50 / 0.299
SD VAE TensorRT FP16	23.8ms	24.4ms	27.18 / 0.056	21.50 / 0.299
TAESD fp16	5.6ms	5.8ms	25.21 / 0.079	21.24 / 0.299

정답 잠재 복원: 정답 영상의 잠재를 그대로 복원한 기준선(수학적 상한은 아님). 생성 결과: DiT가 만든 잠재를 복원했을 때. 두 열은 평가 대상이 다르므로 서로 비교하지 않습니다.

TAESD는 정답 잠재를 복원할 때 2dB를 잃지만, 실제 생성 결과에서는 약 0.27dB(반올림 전 21.504 → 21.236dB)만 잃고 LPIPS는 같았습니다. DiT 출력의 오차가 디코더 오차보다 훨씬 크기 때문입니다. 생성 모델 뒤에 붙는 디코더는 상한 화질보다 생성 결과 화질로 골라야 합니다.

6단계: 인코더 DINOv2-S
인코더 (카메라 6대 × 4프레임, 224×392)	P50	P95	출력 코사인 유사도
fp16	18.8ms	18.9ms	기준
fp16 + compile	16.1ms	16.5ms	1.00000
TensorRT FP16	8.7ms	8.8ms	0.99997
softmax 근사 — 차량용 칩을 위한 정확도 실험

NPU 중에는 지수 함수(exp)가 비싼 칩이 많습니다. 어텐션의 softmax에서 exp(x)를 덧셈·곱셈과 제곱만으로 근사하면 화질이 얼마나 변하는지 쟀습니다.

import torch

def approx_softmax(w, n):
    # exp(x) ≈ (1 + x/2^n)^(2^n): 제곱을 n번 반복. n이 클수록 정확하다
    w = w - w.amax(-1, keepdim=True)
    e = torch.clamp(1 + w / (2 ** n), min=0)
    for _ in range(n):
        e = e * e
    return e / e.sum(-1, keepdim=True)

어텐션	PSNR / LPIPS	기준 일치도
SDPA (기준)	21.50 / 0.299	기준
직접 계산한 정확한 softmax	21.51 / 0.299	50.9dB
근사 n = 6 (제곱 6번)	21.53 / 0.298	39.3dB
근사 n = 4	21.45 / 0.309	30.7dB
근사 n = 2	20.65 / 0.404	25.1dB

n = 6이면 기준과의 일치도는 39.3dB로 출력이 조금 달라지지만 PSNR·LPIPS는 비슷하고, n = 2에서는 LPIPS가 0.1 넘게 나빠졌습니다. GPU에서는 융합된 SDPA 커널(56.6ms)보다 근사 쪽이 오히려 느렸으므로(73ms 안팎), 이 결과는 속도가 아니라 "exp 없는 칩에서 어디까지 근사해도 되는가"에 대한 답입니다.

합치기: 청크 전체 지연

인코더(compile) → DiT(compile + CUDA 그래프) → TAESD(compile)를 한 흐름으로 묶어 300회 쟀습니다.

청크 하나 (4프레임)	P50	P95	처리량 (P50 / P95 기준)
05장 구성 (bf16, SD VAE)	101.7ms	104.7ms	39.3 / 38.2 fps
최적화 구성	26.4ms	27.1ms	151.7 / 147.6 fps

같은 스크립트에서 단계 사이 동기화 없이 잰 값이라 05-6의 단계별 합계(111.9ms)보다 조금 짧습니다. 최대 메모리 0.85GiB.

같은 통합 측정에서 3.9배(101.7 → 26.4ms) 빨라졌고, 이 책의 청크 예산(초당 36장 기준 111.1ms)에 약 4배 여유가 생겼습니다. 조건은 256×144, 10Hz 학습 데이터, MeanFlow NFE 2이며, 입력은 이미 디코딩된 이미지 텐서, 출력은 CPU로 옮긴 화면까지입니다. 단계별로 가장 빠른 TensorRT 결과만 더하면 약 19ms(8.7 + 4.5 + 5.6)라는 후보도 있지만, 이 구성은 하나의 흐름으로 묶어 재지 않은 미측정 값입니다.

04장 DrivingForward에 반정밀도 적용

04-2에서 프레임당 175ms가 걸린 DrivingForward도 같은 관점으로 봤습니다. df_infer.py에 --amp 옵션을 더해 깊이·가우시안 네트워크만 자동 혼합 정밀도로 돌립니다.

$DF eval --amp fp16 --scenes \
  scene-0103,scene-0553,scene-0796,scene-0916,scene-1100 \
  --out /work/outputs/07-1/df_fp16

DrivingForward (5개 장면, 키프레임 197개)	추론 P50	P95	렌더	PSNR / SSIM / LPIPS
fp32 (04-2 구성, 오늘 다시 잼)	175.4ms	178.8ms	6.1ms	21.38 / 0.680 / 0.265
깊이 네트워크만 fp16	162.8ms	164.2ms	6.1ms	21.38 / 0.680 / 0.265

처음에는 추론 전체를 자동 혼합 정밀도로 감쌌다가 역행렬 연산(linalg_inv_out_cuda)이 Half를 지원하지 않는다는 오류로 실패했습니다. 가우시안 단계가 카메라 행렬의 역행렬을 구하는데, 이 연산은 half를 지원하지 않습니다. 그래서 깊이 네트워크만 반정밀도로 돌렸고, 화질은 그대로인 채 7% 빨라졌습니다. 남은 시간 대부분은 float32로 둔 가우시안 네트워크와 후처리이고, 초당 5.6프레임이 6프레임으로 늘어난 정도라 실시간과는 여전히 거리가 멉니다. DiT처럼 크게 줄이려면 가우시안 단계까지 TensorRT로 옮겨야 하며 이 책에서는 다루지 않습니다.

정리
작은 DiT에서는 반정밀도가 오히려 느렸습니다. 계산보다 커널 실행 비용이 지배하는 것으로 보이며(프로파일로 확인하지는 않음), CUDA 그래프(7.0ms)와 TensorRT(4.5ms)가 57ms를 8~13배 줄였습니다.
INT8은 이 입력 크기와 설정에서 속도 이득을 관찰하지 못했습니다. 화질 손실은 작았습니다.
DiT가 줄자 병목은 VAE로 옮겨 갔고, TAESD가 40ms를 5.6ms로 줄이면서 생성 결과 PSNR은 약 0.27dB만 잃었습니다.
청크 전체는 101.7ms에서 26.4ms(P95 27.1ms)로 줄었습니다. 256×144, 10Hz 학습 데이터라는 조건은 05-6과 같으므로, 이 수치도 테슬라 목표와 같은 조건이 아닙니다.
softmax 근사는 제곱 6번이면 PSNR·LPIPS가 기준과 비슷했습니다. 07-2에서는 이 최적화 구성이 20초 롤아웃의 환각과 깜빡임에 영향을 주는지 확인합니다.