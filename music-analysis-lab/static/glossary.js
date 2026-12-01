// Each entry matches the actual estimator, scaling and silence policy in lab/analysis.py.
export const terms = {
  duration: ["Duration", "재생 길이", "원본에 기록된 샘플 프레임이 차지하는 시간입니다.", "T = N / fₛ", "s", "편곡 길이와 레퍼런스 구간을 맞춥니다.",
    "MP3 인코더의 패딩 처리에 따라 디코더별로 길이가 조금 다를 수 있습니다.", "librosa.get_duration"
  ],
  rate: ["Sample Rate", "샘플레이트", "초당 기록하는 샘플 프레임 수입니다.", "fₛ = N / T", "Hz", "분석 가능한 주파수 상한을 확인합니다.",
    "원본과 분석 샘플레이트를 따로 표시합니다. 분석 주파수 상한은 분석 샘플레이트의 절반입니다.", "librosa.resample"
  ],
  channels: ["Channels", "채널 수", "원본 파일에 병렬로 저장된 오디오 채널 수입니다.", "x[n,c],  c = 1 … C", "채널",
    "좌우 채널의 레벨과 주파수 분포를 비교합니다.", "단일 채널은 Mono, 2채널은 L/R, 그 이상은 파일의 채널 순서로 표시합니다.", "librosa.to_mono"
  ],
  wave: ["Waveform", "파형", "시간별 샘플 진폭입니다. 전체 화면에는 각 시간 구간의 최솟값과 최댓값을 표시합니다.", "x[n],  t = n / fₛ", "FS (기준 진폭 1)",
    "어택, 쉼표, 레벨 변화를 찾아 듣습니다.", "긴 파일을 확대한 화면에도 표시용 포락선의 시간 해상도가 적용됩니다.", "librosa.display.waveshow"
  ],
  rms: ["Root Mean Square", "실효 진폭", "샘플을 제곱해 평균을 낸 뒤 제곱근을 취합니다. 채널별 RMS는 그 채널의 전체 샘플에서 계산합니다. 파일 RMS는 모든 채널과 샘플의 제곱평균에서 계산합니다.",
    "RMS = √(Σ x[n]² / N)  ·  L = 20 log₁₀(RMS / 1)", "FS 또는 dBFS", "같은 구간에서 신호의 지속적인 레벨을 비교합니다.",
    "시간 가중과 청각 가중을 사용하는 LUFS와 계산이 다릅니다. 무음은 −∞ dBFS이며 JSON에는 null로 저장합니다.", "librosa.feature.rms"
  ],
  peak: ["Sample Peak Amplitude", "샘플 피크 진폭", "샘플 절댓값 중 가장 큰 값입니다.", "P = max |x[n]|  ·  L = 20 log₁₀(P / 1)",
    "FS 또는 dBFS", "디지털 샘플의 헤드룸을 살펴봅니다.", "재구성한 연속 신호의 true peak와 다를 수 있습니다. 이 앱은 각 채널을 공통 샘플레이트로 변환한 후 측정합니다.", null
  ],
  zcr: ["Zero Crossing Rate", "영교차율", "한 프레임 안에서 이웃한 샘플의 부호가 다른 비율입니다. 0은 양의 부호로 취급합니다.",
    "Z = Σ 1[sign(x[n]) ≠ sign(x[n−1])] / (N−1)", "교차/샘플 간격", "노이즈와 주기적인 소리의 파형 변화를 비교합니다.",
    "DC 오프셋과 작은 노이즈에도 변하며 음높이를 직접 나타내지 않습니다.", "librosa.feature.zero_crossing_rate"
  ],
  spectrum: ["Magnitude Spectrum", "크기 스펙트럼", "Hann 창을 적용한 FFT의 단측 진폭을 시간 평균한 결과입니다.",
    "Aₖ = 2|FFT(w·x)ₖ| / Σw  ·  Lₖ = 20 log₁₀(meanₜ Aₖ)", "Hz, dB re 1 FS", "기본음·배음과 필터 차단 효과를 비교합니다.",
    "DC와 나이퀴스트 빈은 두 배 하지 않습니다. 빈 사이에 놓인 주파수는 여러 빈으로 퍼집니다.", "librosa.stft"
  ],
  spectrogram: ["Spectrogram", "스펙트로그램", "시간에 따라 변하는 주파수별 세기를 색으로 표시합니다.",
    "Pₖ,ₜ = Aₖ,ₜ²  ·  L = 10 log₁₀(mean P / 1²)", "s, Hz, dB re 1 FS²", "어택의 광대역 에너지와 지속음의 배음을 구분합니다.",
    "표시할 때 인접 시간·주파수 빈의 파워를 평균합니다. 그래프 색 범위 밖의 값은 끝 색으로 보입니다.", "librosa.stft"
  ],
  mel: ["Mel Spectrogram", "멜 스펙트로그램", "멜 간격의 삼각 필터 64개로 단측 파워 스펙트럼을 합산합니다.",
    "Mₘ,ₜ = Σ Hₘ,ₖ Aₖ,ₜ²  ·  L = 10 log₁₀ M", "s, 필터 중심 Hz, dB (필터 출력 기준 1)", "대역별 에너지 변화와 음색의 윤곽을 살펴봅니다.",
    "Slaney 면적 정규화를 사용합니다. FFT 진폭의 dBFS와 수치가 다릅니다.", "librosa.feature.melspectrogram"
  ],
  centroid: ["Spectral Centroid", "스펙트럼 중심", "각 FFT 빈의 주파수를 크기 스펙트럼으로 가중한 평균입니다.", "C = Σ fₖ |Xₖ| / Σ |Xₖ|", "Hz",
    "필터를 열거나 하이햇을 더했을 때 고역 비중이 어떻게 변하는지 살펴봅니다.",
    "밝게 들리는 인상은 음량, 음역, 편곡에도 좌우됩니다. 프레임 RMS가 10⁻⁸ FS 이하이면 계산에서 제외합니다.", "librosa.feature.spectral_centroid"
  ],
  bandwidth: ["Spectral Bandwidth", "스펙트럼 대역폭", "주파수 성분이 중심 주위에 퍼진 정도를 나타내는 가중 표준편차입니다.",
    "B = √(Σ |Xₖ|(fₖ − C)² / Σ |Xₖ|)", "Hz", "단순한 톤과 넓게 퍼진 노이즈 성분을 비교합니다.",
    "필터의 −3 dB 대역폭과 정의가 다릅니다. 무음 프레임은 제외합니다.", "librosa.feature.spectral_bandwidth"
  ],
  rolloff: ["Spectral Roll-off", "스펙트럼 롤오프", "누적 크기가 전체 크기의 85%에 처음 도달하는 빈의 주파수입니다.",
    "R = min fⱼ such that Σₖ≤ⱼ |Xₖ| ≥ 0.85 Σₖ |Xₖ|", "Hz", "심벌과 노이즈 등 고역의 변화를 비교합니다.",
    "본 구현은 크기 가중 85%입니다. 파워 가중이나 다른 백분율을 사용한 값과 달라집니다.", "librosa.feature.spectral_rolloff"
  ],
  strength: ["Onset Strength", "온셋 강도", "연속된 로그 멜 프레임에서 대역별 양의 변화량을 평균합니다.",
    "O[t] = meanₘ max(0, Mᵈᴮ[m,t] − Mᵈᴮ[m,t−1])", "상대 변화량", "타격이나 새 음의 시작 후보를 찾습니다.",
    "레가토와 약한 어택에서는 변화가 작고 잔향과 노이즈도 반응을 만듭니다.", "librosa.onset.onset_strength"
  ],
  onsets: ["Onset Detection", "온셋 검출", "온셋 강도의 국소 피크에서 새 소리의 시작 시점을 추정합니다.", "tᵢ = frameᵢ × hop / fₛ", "s",
    "타악기 시작점이나 편집 후보를 찾습니다.", "피크 선택 문턱값과 프레임 간격에 영향을 받습니다. 모든 음표를 검출하지는 않습니다.", "librosa.onset.onset_detect"
  ],
  density: ["Onset Density", "온셋 밀도", "검출된 온셋 수를 파일 길이로 나눈 값입니다.", "D = Nₒₙₛₑₜ / T", "회/s",
    "같은 검출 설정에서 편곡의 이벤트 빈도를 비교합니다.", "주관적 밀도는 음색과 레이어에도 영향을 받습니다.", "librosa.onset.onset_detect"
  ],
  beats: ["Beat Tracking", "박 위치 추정", "온셋 강도와 템포를 이용해 규칙적인 박의 위치를 동적 계획법으로 추정합니다.", "이전 경로 점수 + 현재 강도 − 박 간격 이탈 비용",
    "s", "클릭이나 그리드와 실제 음악의 정렬을 확인합니다.", "싱코페이션, 변박, 약한 타격에서는 그리드가 어긋날 수 있습니다.", "librosa.beat.beat_track"
  ],
  bpm: ["Estimated Tempo", "추정 템포", "온셋 강도의 주기성과 박 추적으로 구한 대표 템포입니다. 구간 그래프는 인접 박 간격을 환산합니다.",
    "BPMᵢ = 60 / (tᵢ − tᵢ₋₁)", "BPM", "세션 템포 설정의 출발점으로 사용합니다.",
    "반속·배속과 프레임 양자화 오차가 생길 수 있습니다. 2초 미만이거나 검출 온셋과 추적 박이 각각 3개 미만이면 보류합니다.", "librosa.beat.beat_track"
  ],
  chroma: ["Chromagram", "크로마그램", "FFT 파워를 옥타브에 관계없이 12개 음이름으로 투영한 시간 지도입니다.", "c[p,t] = Σ H[p,k] A[k,t]²",
    "상대 강도 0–1", "화음과 반복되는 음이름의 변화를 찾습니다.", "A4=440 Hz, 12평균율 기준입니다. 시간 구간별 최댓값으로 나누므로 음량 차이를 읽을 수 없습니다.",
    "librosa.feature.chroma_stft"
  ],
  pitch: ["Pitch Class Distribution", "음고류 분포", "크로마 파워를 시간 합산하고 12개 성분의 합으로 나눕니다.", "pⱼ = Σₜ c[j,t] / Σⱼ,ₜ c[j,t]",
    "비율 또는 %", "어떤 음이름이 편곡에서 두드러지는지 살펴봅니다.", "배음과 타악기도 기여하므로 연주한 음표의 개수와 다릅니다. 무음에서는 모두 0입니다.",
    "librosa.feature.chroma_stft"
  ],
  key: ["Estimated Key", "추정 조성", "원본과 타악기를 약하게 한 신호의 음고 분포를 각각 장·단조 프로필 24개와 비교합니다.",
    "rₖ = corr(CQT 음고류 분포, Krumhansl–Kessler 프로필ₖ)", "으뜸음·선법, r (단위 없음)", "조옮김·레퍼런스 분석을 위한 후보를 얻습니다.",
    "두 분석이 모두 같은 키를 뚜렷하게 지지하면 대표 키로 표시합니다. 박과 박자표가 있으면 16마디 구간별로도 비교합니다. 평행조·관계조와 전조에 취약합니다. 상관계수는 정답 확률이 아닙니다.", null
  ],
  bands: ["Frequency Distribution", "주파수 대역 분포", "단측 스펙트럼의 제곱을 주파수 대역별로 합산해 비율을 구합니다.",
    "Pᵦ = 100 × Σₖ∈ᵦ,ₜ Aₖ,ₜ² / Σₖ,ₜ Aₖ,ₜ²", "%", "저역·중역·고역의 배분을 레퍼런스와 비교합니다.",
    "경계는 60, 250, 2000, 6000 Hz입니다. 공통 분석 나이퀴스트까지만 포함합니다.", "librosa.stft"
  ]
};
export const docURL = slug => 'https://librosa.org/doc/0.11.0/generated/' + slug + '.html';
