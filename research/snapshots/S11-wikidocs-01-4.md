<!-- excerpt: https://wikidocs.net/498614
     fetched: 2026-12-08 (KST)
     note: short quotations of the passages this project relies on. Full text is not redistributed; fetch the URL.
     copyright remains with the author. -->

기능적 재현(차 뒤 상공 실사형 영상)과 구조적 재현(시각 특징 조건, few-step 생성, 자기회귀 청크)을 구분한다.

Track A는 장면별 3DGS 최적화, Track B는 사전학습 feed-forward, Track C는 소형 생성 모델(목표 33M~450M)이다.

청크 생성 허용 시간: 1000 × N / F ms (N=프레임 수, F=목표 FPS). 36fps·8프레임이면 222.2 ms.

정답 데이터는 CARLA 시뮬레이션 GT와 3DGS Pseudo-GT로 만들고, "이름부터 구분해 부르고, Pseudo-GT에 실제 정답과 같은 신뢰를 주지 않습니다."
