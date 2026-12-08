<!-- excerpt: https://wikidocs.net/498643
     fetched: 2026-12-08 (KST)
     note: short quotations of the passages this project relies on. Full text is not redistributed; fetch the URL.
     copyright remains with the author. -->

05장 구성(DiT+SD VAE) 101.7 ms -> 최적화 구성 26.4 ms (256×144, 4프레임 청크, MeanFlow NFE 2, RTX 3090).

"TensorRT는 ... 05장 기준 57.2ms에서 12.7배 줄였습니다." CUDA 그래프는 57.2 ms에서 7.0 ms(8.2배).

"INT8은 이 입력 크기와 설정에서 속도 이득을 관찰하지 못했습니다. 화질 손실은 작았습니다."

"DiT가 줄자 병목은 VAE로 옮겨 갔고, TAESD가 40ms를 5.6ms로 줄이면서 생성 결과 PSNR은 약 0.27dB만 잃었습니다."
