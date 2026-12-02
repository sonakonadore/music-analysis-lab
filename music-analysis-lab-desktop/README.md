# Music Analysis Lab for macOS

Finder에서 여는 Music Analysis Lab 데스크톱 앱입니다. Apple Silicon Mac과 macOS 14 이상용으로 빌드했습니다.

## 설치와 실행

1. **Music Analysis Lab 1.4.0 - macOS.zip**을 더블클릭해 압축을 풉니다.
2. **Music Analysis Lab.app**을 사용자 응용 프로그램 폴더(`~/Applications`)로 옮깁니다. Studio Library와 각각 독립된 아이콘으로 나타납니다.
3. 앱을 열고 기본 예제의 파형이 표시되면 **⌘O** 또는 **음원 추가**로 WAV, MP3, FLAC를 엽니다. Finder에서 앱 아이콘이나 앱 창으로 파일을 드래그해도 됩니다.

앱 번들에는 Python 3.13, NumPy, SciPy, librosa, SoundFile, Plotly와 예제 음악을 포함했습니다. 별도의 Python 설치, API 키, 터미널 실행이 필요하지 않습니다. 이 빌드는 로컬용 ad-hoc 서명을 사용합니다. Apple Developer ID 서명과 공증은 적용하지 않았습니다.

## 스테레오 분석

기본 분석 샘플레이트는 48 kHz이며 입력 채널을 유지합니다. Audio Analysis의 Time 탭은 채널별 RMS와 피크, Frequency 탭은 채널별 크기 스펙트럼과 L·R 또는 L+R 평균 파워 스펙트로그램을 표시합니다. 모노 파일은 Mono 한 줄, 스테레오 파일은 L/R, 다채널 파일은 파일 순서대로 표시합니다. Harmony에서는 원본과 타악기 감쇠본의 키 후보 12위까지 비교합니다. 구간 기준 설정에서 이 곡의 박자표·기준 BPM·첫 마디 시작을 지정할 수 있습니다. 정규화는 가장 높은 채널 피크를 기준으로 같은 게인을 적용합니다.

## 사용 방법

| 동작 | 앱에서의 조작 |
|---|---|
| 음원 재생·구간 재생 | 파형의 재생 버튼. 파형을 드래그한 뒤 선택 구간 재생 |
| 분석 설정 | ⌘, 또는 우측 상단 분석 설정. 전체 파일의 샘플레이트·FFT·홉 변경 |
| 음원 분석 | Audio Analysis에서 Time, Frequency, Rhythm, Harmony 탭 선택. Info로 식, 단위, 한계 확인 |
| 비교 | Reference Comparison에서 파일 2개 이상 선택. 원본 또는 −1 dBFS 피크 정규화, 초 또는 진행률 선택 |
| 실험 | Experiment Lab에서 파형·위상·진폭·길이·필터·게인을 조절하고 실행. A/B 재생 및 그래프 비교 |
| 감상 기록 | Listening Notes에서 들은 인상과 1–7점을 입력한 뒤 로컬에 저장. 앱을 다시 열고 같은 파일을 선택하면 복원 |
| 내보내기 | 분석 내보내기에서 JSON·요약 CSV·프레임 CSV 선택. 그래프 오른쪽 버튼으로 PNG 저장. macOS 저장 창에서 위치 지정 |

**Listening Notes → 제작자 기준값**에서 알고 있는 BPM이나 곡 전체 조성만 입력하고 **기준값 저장**을 누르세요. BPM의 한 박이 어떤 음표인지도 적을 수 있습니다. 같은 내용의 음원을 다시 열면 기준값이 복원됩니다. 저장한 기준값 모음 JSON은 파일별 기준값, 당시의 자동 추정과 후보, 분석 설정을 담습니다. 이 기록은 향후 알고리즘 검증과 학습용 예제로 쓸 수 있으며, 저장하는 순간 자동 추정을 변경하거나 모델을 재학습하지 않습니다.

## 데이터와 웹 버전

기존 웹 버전과 데스크톱 앱은 동시에 사용할 수 있습니다. 앱은 AppKit 창 안에 번들에 포함한 인터페이스를 표시하며, 분석 엔진과는 프로세스 간 파이프로 통신합니다. 기존 웹 서버의 포트나 상태에 의존하지 않습니다. 음원은 앱 내 미디어 플레이어에서 재생하며, 지원하지 않는 코덱은 로컬에서 PCM WAV로 변환합니다. 재생 시간이 약 3.5초 동안 움직이지 않으면 일시 정지하고 재생 위치가 멈췄다는 메시지를 표시합니다. 피크 정규화·BPM·조성 추정과 내보내기 형식은 웹 버전과 같은 규칙을 사용합니다.

- 감상 기록은 앱 전용 **~/Library/Application Support/local.music-analysis-lab.desktop/Listening Notes.json**에 저장합니다. 브라우저에 저장한 노트는 별도로 유지됩니다.
- 열어 둔 파일은 세션 동안 임시 사본으로 관리하며 앱을 정상 종료할 때 정리합니다. 분석 결과를 보관하려면 내보내기를 사용하세요.
- 첫 분석 때 Numba가 계산 코드를 준비합니다. 캐시는 **~/Library/Caches/local.music-analysis-lab.desktop**에 생성됩니다.
- 단일 파일은 최대 128 MiB, 10분이며 디코딩 후 채널 합계 6천만 샘플까지 분석합니다. 공식 문서 링크는 선택할 때 기본 브라우저에서 열립니다.

## 소스와 빌드

`Sources/`는 macOS 메뉴·창·파일 대화상자·재생 및 분석 엔진 통신을, `interface/`는 그래프와 조작 화면을, `engine/`은 측정·합성 알고리즘을 담당합니다. 사용자가 분석한 음원이나 개인 기록은 빌드에 포함하지 않습니다.

소스 체크아웃에서는 먼저 상위 README의 예제 생성 명령을 실행하세요.

빌드에는 macOS SDK와 Swift 컴파일러, 재배치 가능한 Apple Silicon용 CPython 3.13(python-build-standalone)이 필요합니다. uv 관리형 Python 3.13으로 만든 프로젝트 가상환경에서 다음과 같이 빌드할 수 있습니다. 완성된 앱을 사용하는 Mac에는 이 도구들이 필요하지 않습니다.

```sh
uv python install 3.13
uv venv --python 3.13 --managed-python .venv
uv pip install --python .venv/bin/python -r requirements.txt
.venv/bin/python build_app.py "Music Analysis Lab - macOS.zip"
```

출력 파일명은 새 경로를 지정하세요. 빌드 시 임시 로컬 경로에서 서명·검증한 앱을 ZIP으로 묶습니다. ZIP 안 최상위 항목은 **Music Analysis Lab.app**입니다.

## 실제 동작 검증

Apple Silicon · macOS 14.7.3의 실제 앱 창에서 스테레오 WAV를 열어 48 kHz 기본값, 채널별 레벨·스펙트럼과 내보내기를 확인했습니다. 검사 스위치 `--stereo`는 1.5 kHz 왼쪽 채널과 15 kHz 오른쪽 채널을 가진 WAV를 생성합니다. 세부 측정과 한계는 [검증 기록](../music-analysis-lab/docs/VALIDATION.md)에 있습니다.
