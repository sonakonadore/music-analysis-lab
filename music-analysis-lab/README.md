# Music Analysis Lab

작곡가와 프로듀서가 **들은 인상과 측정한 특성을 같은 음원에서 비교하는 로컬 음악 분석 도구**입니다. 파형에서 구간을 골라 다시 듣고, 레퍼런스나 필터 처리 전후 신호를 같은 조건에서 측정할 수 있습니다.

![Music Analysis Lab의 실제 Overview 화면](docs/screenshots/01-overview.png)

## 실행

이 Mac에서는 프로젝트 디렉터리의 가상환경에 필요한 패키지가 설치되어 있습니다. **start.command**를 열거나 이 디렉터리에서 아래 명령을 실행하세요. 서버가 이미 실행 중이면 브라우저에서 주소만 열면 됩니다.

```sh
./.venv/bin/python app.py
```

브라우저에서 [Music Analysis Lab 열기](http://127.0.0.1:8765)를 선택하세요. 종료하려면 실행한 터미널에서 Control-C를 누릅니다. 포트가 다른 프로그램에서 사용 중이면 `./.venv/bin/python app.py --port 8766`으로 실행하고 주소의 포트도 8766으로 변경하세요.

### 새 Mac에 설치

Apple Silicon, macOS 14.7.3, Python 3.13에서 검증했습니다. ZIP으로 옮겼다면 압축을 풀고 터미널에서 `music-analysis-lab` 디렉터리로 이동한 뒤 실행하세요. 아래 명령에서 `python3.13`은 설치된 Python 3.13 실행 파일을 가리킵니다.

```sh
python3.13 -m venv .venv
./.venv/bin/python -m pip install -r requirements.txt
./.venv/bin/python -m tools.make_examples
./.venv/bin/python app.py
```

패키지를 처음 설치할 때 인터넷 연결이 필요합니다. 분석, 그래프, 시연 음원, 재생, 파일 내보내기는 설치 후 오프라인에서 실행할 수 있습니다. 첫 분석에는 librosa와 Numba의 초기화 시간이 추가됩니다. 진행 표시가 사라지고 실제 파형이 나타나면 시연을 시작하세요.

## 분석 채널

기본 48 kHz, FFT 2,048, hop 512를 사용합니다. 레벨과 크기 스펙트럼은 원본 채널별로 표시합니다. 주파수 탭에서는 L·R 채널이나 L+R 평균 파워를 선택해 스펙트로그램과 멜 스펙트로그램을 확인할 수 있습니다. 곡 전체 BPM과 조성은 채널 평균 파워에서 한 번씩 추정합니다. 정규화는 가장 큰 채널 피크를 기준으로 모든 채널에 같은 게인을 적용합니다.

## 3분 시연

1. **Overview**에서 기본 WAV *Amber Circuit*을 재생합니다. 파형 위를 가로로 드래그하고 **선택 구간 재생**을 눌러 킥과 하이햇이 겹치는 부분을 다시 들어 보세요. 이 파일은 프로젝트에서 만든 16초 스테레오 음악입니다.
2. **Audio Analysis → Frequency**에서 저역의 지속음과 타격 순간의 광대역 성분을 스펙트로그램으로 찾습니다. Centroid의 **ⓘ**를 열면 크기 스펙트럼으로 가중한 주파수 평균이라는 식이 나옵니다.
3. **Reference Comparison → 필터 처리 예제 추가**를 누릅니다. 기본 설정에서 원본의 평균 중심은 약 **2,215 Hz**, 1.4 kHz 저역 통과 필터를 적용한 12초 버전은 약 **457 Hz**입니다. 이 예제는 길이와 게인도 다르므로 필터 하나의 효과를 분리해 보려면 다음 실험을 사용하세요.
4. **Experiment Lab**에서 220 Hz 톱니파, 게인 0 dB, 두 번째 신호 끔을 선택합니다. 저역 통과 필터의 차단 주파수를 바꿔 실행한 뒤 A와 B를 들어 보세요. 기본음 주위에 남은 배음을 스펙트럼으로 확인할 수 있습니다.
5. **Listening Notes**에서 Brightness를 1–7점으로 평가하고 어느 소리를 들었는지 적습니다. **로컬에 저장**으로 보관합니다. 내보낸 노트 JSON에는 기록 당시 분석 설정과 측정값도 들어갑니다.

## 메뉴와 조작

| 메뉴 | 할 수 있는 일 |
|---|---|
| Overview | 현재 파일 재생, 파형 구간 선택, 주요 측정값·스펙트로그램·세션 파일·설정 확인 |
| Audio Analysis | Time, Frequency, Rhythm, Harmony 탭에서 시간별 지표, 박·온셋, 6초 창의 추정 조성 확인 |
| Reference Comparison | 두 개 이상의 파일 선택, 원본 또는 −1 dBFS 피크 정규화, 중첩 스펙트럼·시간 궤적·대역 및 음고류 분포·수치 표 비교 |
| Experiment Lab | 5가지 신호의 주파수·진폭·위상·길이 조절, A+B 합성, 저역/고역 통과·게인, A/B 청취·측정 |
| Listening Notes | 선택 항목만 점수 입력, 메모 저장, 같은 파일의 측정값과 나란히 열람 |
| Glossary | 영문·한글 명칭, 정의, 식, 단위, 제작에서의 활용, 해석 주의사항 검색 |

- **음원 추가** 또는 드래그 앤 드롭으로 여러 파일을 엽니다. WAV, FLAC, MP3를 검증했습니다. 지원 범위 안의 파일 전체를 분석합니다. 같은 내용의 파일은 SHA-256으로 식별합니다.
- **그래프 조작**은 드래그로 확대, 더블클릭으로 전체 보기입니다. 일반 그래프에 마우스를 올리면 이동·확대·축소 도구가 나타납니다. 파형에서 선택한 범위는 해당 구간만 재생할 수 있습니다. 요약값과 내보낸 분석은 계속 전체 파일 기준입니다.
- **분석 설정**에서 공통 샘플레이트, FFT 크기, 홉 길이를 바꿀 수 있습니다. 재분석 후 새 설정과 새 측정값이 함께 적용됩니다. 원본 재생은 원래 채널과 속도를 사용합니다.
- **시간축 비교**의 초 단위는 각 파일의 시작을 0초에 맞춥니다. 진행률 단위는 각 파일의 전체 길이를 100%로 환산합니다. BPM 동기화나 구간 자동 매칭은 수행하지 않습니다.
- **추정 보류**는 증거가 부족한 경우입니다. 박 추적의 반속·배속이나 관계조 혼동이 있을 수 있습니다. 점수나 조성 추정 결과로 작품의 가치를 판정하지 않습니다.

## 데이터 저장과 내보내기

| 형식 | 내용 | 위치 |
|---|---|---|
| Summary CSV | 파일명, SHA-256, 원본 메타데이터, 분석 설정, 정규화·게인, 전체 지표 | Audio Analysis, Reference Comparison, Experiment Lab의 내보내기 |
| Frames CSV | 프레임 중심 시각, 선형 RMS·피크, 영교차율, 스펙트럼 지표, 온셋 강도 | 같은 내보내기 창 |
| 분석 JSON | 설정, 요약, 시간별 특징, 박·온셋 시각, 파형 포락선, 평균 스펙트럼, 표시용 행렬, 국소 조성 | 같은 내보내기 창 |
| 그래프 PNG | 현재 확대 범위와 눈금·단위를 포함한 그래프 한 장 | 그래프 우측 다운로드 버튼 |
| 감상 JSON | 음원 해시, 평가, 메모, 저장 시각, 분석 조건 및 측정값 | Listening Notes → JSON 저장 |

CSV는 UTF-8 BOM을 사용합니다. 분석 JSON의 시간은 초, 주파수는 Hz입니다. 무음의 dB값, 판단을 보류한 추정값, 무음 프레임의 주파수 지표는 JSON에서 `null`이며 CSV에서는 빈 칸입니다. 파형·행렬의 해상도는 [계산 방식 문서](docs/ALGORITHMS.md)에 설명되어 있습니다.

앱은 **127.0.0.1**에만 바인딩합니다. 브라우저가 선택한 음원을 같은 Mac의 Python 프로세스에 전달하며 외부 API, CDN, 계정이나 키를 사용하지 않습니다. 업로드 원본을 서버의 라이브러리에 보관하지 않습니다. 새로 고침하면 세션 파일과 분석 결과를 다시 열어야 합니다. 저장한 감상 기록은 브라우저의 같은 주소·포트에 남아 같은 내용의 파일을 다시 열면 복원됩니다. 다른 브라우저나 Mac으로 기록을 가져갈 때는 JSON을 저장해 두세요. 공식 문서 링크는 사용자가 열 때 인터넷에 연결됩니다.

## 검증과 자료

- [분석 알고리즘·함수별 설명](docs/ALGORITHMS.md)
- [테스트 환경, 수치 비교, 브라우저 검증과 한계](docs/VALIDATION.md)
- 발표용 실제 화면 — [Overview](docs/screenshots/01-overview.png) · [음악 파일 업로드 분석](docs/screenshots/02-audio-analysis.png) · [레퍼런스 비교](docs/screenshots/03-reference-comparison.png) · [실험 A/B](docs/screenshots/04-experiment-lab.png)
- 자동 검사 — 프로젝트 루트에서 `./.venv/bin/python -m unittest discover -s tests -v`
- 예제 재생성 — 프로젝트 루트에서 `./.venv/bin/python -m tools.make_examples`

## 소스 구조

```text
app.py                    로컬 서버, 업로드·실험·재생 API
lab/analysis.py           파일 디코딩, 공통 전처리, MIR·DSP 분석 엔진
lab/synthesis.py          오실레이터, 필터, 게인, 예제 작곡
templates/index.html      앱의 접근성·내비게이션 구조
static/ui.js              파일 세션, 메뉴, 플레이어, 기록·내보내기
static/plots.js           Plotly 그래프와 PNG 저장
static/glossary.js        지표별 학습 자료
static/style.css          반응형 로컬 UI
examples/                 시연 WAV·FLAC
tools/make_examples.py    같은 예제 음악을 다시 만드는 스크립트
tests/                    신호 정확도·API·브라우저 검사
docs/                     계산 원리, 검증 기록, 발표용 화면
```
