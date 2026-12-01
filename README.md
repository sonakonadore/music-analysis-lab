# Music Analysis Lab

작곡가와 프로듀서를 위한 macOS 로컬 음악 분석 도구입니다. 스테레오 파일의 L/R 레벨과 스펙트럼을 비교하고 곡 전체의 BPM·조성을 추정합니다. 음원과 감상 기록은 Mac에서 처리합니다.

프로듀서 소낙(sonakonadore)이 편곡과 믹싱 중에 들은 차이를 수치로 확인하기 위해 만든 도구입니다. [로컬에서 실행하는 방법](#실행) · [소낙의 음악](https://www.youtube.com/@sonakonadore)

## 실행

Apple Silicon Mac에서 Python 3.13을 사용합니다. 아래 명령은 프로젝트 가상환경을 만들고 시연용 스테레오 루프를 로컬에서 합성합니다.

```sh
cd music-analysis-lab
python3.13 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python -m tools.make_examples
.venv/bin/python app.py
```

브라우저에서 `http://127.0.0.1:8765`를 엽니다. 독립 실행형 `.app`은 Apple Silicon용 재배치 가능한 Python 3.13과 Xcode Command Line Tools를 사용해 빌드합니다. [macOS 앱 빌드 및 사용법](music-analysis-lab-desktop/README.md)

## 측정 및 검증

기본 분석 조건은 48 kHz, Hann 창, FFT 2,048, hop 512입니다. 원본이 모노이면 한 채널을, 스테레오이면 L/R을 분석합니다. 레퍼런스 비교에서는 모든 파일에 공통 샘플레이트를 적용하고 파일별 피크 정규화 시 채널 간 레벨 차이를 보존합니다. BPM은 전체 채널의 파워를 종합해 추정합니다. 조성은 원본과 타악기 감쇠본에서 따로 순위를 계산하고 두 결과가 일치하는지 확인합니다.

엔진과 업로드 경로는 `music-analysis-lab` 폴더에서 `.venv/bin/python -m unittest discover -s tests -v`로 검사합니다. [분석 알고리즘](music-analysis-lab/docs/ALGORITHMS.md) · [테스트 결과와 한계](music-analysis-lab/docs/VALIDATION.md)
