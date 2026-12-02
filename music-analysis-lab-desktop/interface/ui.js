import {
  terms,
  formulaSymbols,
  docURL
} from "./glossary.js";
import {
  line,
  plot,
  drawHeat,
  drawWave,
  spectrum,
  bars,
  dbs,
  colors,
  downloadPlot
} from "./plots.js";
const $ = id => document.getElementById(id);
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;"
} [c]));
const paths = {
  overview: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  audio: '<path d="M2 12h3l2-7 3 15 4-17 3 14 2-5h3"/>',
  compare: '<path d="M4 5v14m5-11v8m5-14v20m5-17v14"/>',
  lab: '<path d="M9 3h6m-5 0v6l-6 10a1.3 1.3 0 001 2h14a1.3 1.3 0 001-2L14 9V3M7.5 15h9"/>',
  notes: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6m-6 4h6m-6 4h4"/>',
  book: '<path d="M3 4c4-1 6 0 9 2 3-2 5-3 9-2v14c-4-1-6 0-9 2-3-2-5-3-9-2zM12 6v14"/>',
  settings: '<path d="M3 6h6m4 0h8M3 12h11m4 0h3M3 18h3m4 0h11"/><circle cx="11" cy="6" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="8" cy="18" r="2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4"/>',
  play: '<path fill="currentColor" stroke="none" d="M7 3l14 9-14 9z"/>',
  pause: '<path fill="currentColor" stroke="none" d="M6 4h4v16H6zm8 0h4v16h-4z"/>',
  headphones: '<path d="M4 13v-2a8 8 0 0116 0v2"/><rect x="3" y="12" width="4" height="7" rx="2"/><rect x="17" y="12" width="4" height="7" rx="2"/>'
};
const ico = k =>
  '<svg class="ico" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">' +
  paths[k] + '</svg>';
const pages = {
  overview: "Overview",
  audio: "Audio Analysis",
  compare: "Reference Comparison",
  lab: "Experiment Lab",
  notes: "Listening Notes",
  book: "Glossary"
};
const examples = ["Amber Circuit.wav", "Amber Circuit - Filtered.flac"];
const labels = {
  overview: "Session overview",
  audio: "Audio analysis",
  compare: "Reference comparison",
  lab: "Experiment lab",
  notes: "Listening notes",
  book: "Glossary"
};
const state = {
  page: "overview",
  files: [],
  active: null,
  cfg: {
    sample_rate: 48000,
    n_fft: 2048,
    hop_length: 512
  },
  normalized: false,
  axis: "seconds",
  metric: "rms",
  selected: new Set(),
  tab: "Time",
  exp: null
};
let selection = null;
let nextID = 1,
  toastTimer, working = false,
  drawJobs = [],
  exParams = {
    a: {
      shape: "sawtooth",
      frequency: 220,
      amplitude: .45,
      phase: 0
    },
    b: {
      shape: "sine",
      frequency: 330,
      amplitude: .25,
      phase: 0
    },
    duration: 2,
    mix: false,
    filter: "lowpass",
    cutoff: 900,
    gain: 0
  };
const noteLabels = ["Brightness", "Warmth", "Punchiness", "Groove", "Density", "Clarity"];
const metricNames = {
  rms: "RMS level",
  peak: "Sample peak",
  zcr: "Zero crossing rate",
  centroid: "Spectral centroid",
  bandwidth: "Spectral bandwidth",
  rolloff: "Spectral roll-off",
  strength: "Onset strength"
};
const num = (v, d = 1) => v == null ? "—" : v.toLocaleString("en-US", {
  maximumFractionDigits: d,
  minimumFractionDigits: d
});
const dbText = (v, d = 1) => v == null ? "−∞" : num(v, d);
const sec = v => Math.floor(v / 60) + ":" + String(Math.floor(v % 60)).padStart(2, "0");
const active = () => state.files.find(f => f.id === state.active);
const info = k => '<button class="info" data-info="' + k + '" aria-label="' + esc(terms[k][0]) + ' 정보">i</button>';
const btn = (action, title, icon, cls = "btn") => '<button class="' + cls + '" data-action="' + action + '">' + (
  icon ? ico(icon) : "") + title + '</button>';
const opts = (values, v) => values.map(n => '<option value="' + esc(n) + '" ' + (n == v ? "selected" : "") + '>' +
  esc(n) + '</option>').join("");
const tag = (text) => '<span class="pill">' + esc(text) + '</span>';

function toast(msg) {
  $("toast").textContent = msg;
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $("toast").hidden = true, 5500)
}
async function busy(label, fn) {
  if (working) return;
  working = true;
  $("busy-label").textContent = label;
  $("busy").hidden = false;
  document.querySelectorAll(".workspace,.sidebar").forEach(e => e.inert = true);
  try {
    await fn()
  } catch (e) {
    toast(e.message || String(e))
  } finally {
    working = false;
    $("busy").hidden = true;
    document.querySelectorAll(".workspace,.sidebar").forEach(e => e.inert = false)
  }
}
// WebKit exchanges data with the bundle's AppKit controller over local IPC.
function native(action, fields = {}) {
  return window.webkit.messageHandlers.lab.postMessage({action, ...fields});
}
async function compute(action, fields) {
  const envelope = JSON.parse(await native(action, fields));
  if (envelope.error) throw Error(envelope.error);
  return envelope.result;
}
let noteStore = {};
const pendingImports = [];
let importing = false;
window.receiveAudioFiles = async files => {
  pendingImports.push(...files);
  if (importing) return;
  importing = true;
  try {
    while (pendingImports.length) {
      if (working) { await new Promise(resolve => setTimeout(resolve, 80)); continue; }
      await uploadFiles(pendingImports.splice(0));
    }
  } finally { importing = false; }
};
function signature(cfg, norm) {
  return [cfg.sample_rate, cfg.n_fft, cfg.hop_length, norm, cfg.meter || "auto", cfg.pulse_bpm ?? "", cfg.downbeat ?? ""].join("/")
}
async function measured(f, cfg = state.cfg, norm = false, grid = f.grid) {
  cfg = {...cfg, ...grid};
  const key = signature(cfg, norm);
  if (f.cache.has(key)) return f.cache.get(key);
  const r = await compute("analyze", {token:f.file.token, settings:{...cfg, normalize:norm}});
  if (f.cache.size >= 4) f.cache.delete(f.cache.keys().next().value);
  f.cache.set(key, r);
  return r;
}
async function add(file, demo = false) {
  const f = {
    id: nextID++,
    file,
    demo,

    cache: new Map()
  };
  try {
    f.raw = await measured(f);
    const dup = state.files.find(x => x.raw.sha256 === f.raw.sha256);
    if (dup) {

      state.active = dup.id;
      state.selected.add(dup.id);
      return
    }
    if (state.normalized) f.norm = await measured(f, state.cfg, true);
    state.files.push(f);
    state.active = f.id;
    state.selected.add(f.id);
  } catch (e) {

    throw e
  }
}
async function addDemo(i) {
  await add(await native("example", {index:i}), true);
}
async function uploadFiles(files) {
  await busy("음원 분석 중…", async () => {
    const errors = [];
    for (const f of files) {
      try {
        $("busy-label").textContent = f.name + " 분석 중…";
        await add(f)
      } catch (e) {
        errors.push(f.name + " · " + e.message)
      }
    }
    render();
    if (errors.length) toast(errors.join(" / "));
  });

}
const fileTitle = f => f.file.name.replace(/\.[^.]+$/, "");
const shortMeta = r => [r.source.format, (r.source.source_rate / 1000) + " kHz", r.source.channels === 1 ? "Mono" : r
  .source.channels === 2 ? "Stereo" : r.source.channels + " ch", num(r.source.duration, 2) + " s"
].join("  ·  ");

function fileSelect() {
  return '<label class="row">음원 <select id="file-select">' + state.files.map(f => '<option value="' + f.id + '" ' + (
    f === active() ? "selected" : "") + '>' + esc(f.file.name) + '</option>').join("") + '</select></label>'
}

function head() {
  const subtitle = state.page === "book" ? '<p class="sub">분석에 쓰이는 지표의 계산 원리, 단위와 해석 방법을 확인하세요.</p>' : "";
  return '<div class="pagehead"><div><h1>' + labels[state.page] + '</h1>' + subtitle + '</div>' + (['overview',
    'audio', 'compare', 'notes'
  ].includes(state.page) ? btn("upload", "음원 추가", "plus", "primary") : "") + '</div>';
}

function graph(title, term, id, fn, caption = "") {
  drawJobs.push(fn);
  return '<section class="card"><div class="cardhead"><h2 class="inline">' + title + ' ' + info(term) +
    '</h2><div class="charttools"><button data-image="' + id + '" class="textbtn" title="그래프 PNG 저장" aria-label="' +
    esc(title) + ' PNG 저장">' + ico("download") + '</button></div></div><div id="' + id + '" class="cardplot"></div>' +
    (caption ? '<div class="chartcap">' + caption + '</div>' : "") + '</section>';
}

function waveform(f) {
  const r = f.raw;
  drawJobs.push(async () => {
    await drawWave("wave", r);
    const el = $("wave");
    if (!el) return;
    el.on("plotly_relayout", change => {
      const left = change["xaxis.range[0]"],
        right = change["xaxis.range[1]"];
      if (left == null && !change["xaxis.autorange"]) return;
      selection = left != null ? [Math.max(0, left), Math.min(r.source.duration, right)] : null;
      if (selection && selection[1] - selection[0] < .005) selection = null;
      if ($("segment")) {
        $("segment").hidden = !selection;
        if (selection) $("segment-label").textContent = num(selection[0], 2) + " – " + num(selection[1],
          2) + " s"
      }
    });
  });
  return '<section class="hero"><div class="row spread"><span class="eyebrow inline">' + ico("audio") + ' WAVEFORM ' +
    info("wave") + '</span>' + tag(f.demo ? "Demo file" : "Uploaded file") + '</div><h2>' + esc(fileTitle(f)) +
    '</h2><div class="spec">' + esc(shortMeta(r)) +
    '</div><div id="wave" class="wplot"></div><div class="transport"><button class="play" data-action="play" id="play" aria-label="재생">' +
    ico("play") + '</button><span class="clock" id="time">0:00 / ' + sec(r.source.duration) +
    '</span><input id="seek" type="range" aria-label="재생 위치" min="0" max="' + r.source.duration +
    '" step=".01" value="0"><button data-image="wave" class="textbtn" style="color:#c2c8b8" aria-label="Waveform PNG 저장">' +
    ico("download") + '</button></div><p class="playback-message" role="status" hidden></p><div class="row segment" id="segment" hidden><span id="segment-label"></span>' +
    btn("play-segment", "선택 구간 재생", "play", "plain") + btn("clear-segment", "전체 구간", null, "plain") +
    '</div></section>';
}

function channelLevels(r, key) {
  return r.channel_results.map(c => '<span class="channel-level"><small>' + esc(c.label) +
    '</small> ' + dbText(c[key], 1) + '</span>').join(" ");
}

let heatChannel = 0;
function combinedHeatLabel(r) {
  return r.channel_results.length === 2 ? "L+R · 평균 파워" : "모든 채널 · 평균 파워";
}
function heatSelector(r) {
  if (r.channel_results.length === 1) return "Mono";
  const index = Math.min(heatChannel, r.channel_results.length - 1);
  return '<label>표시 채널 <select id="heat-channel">' +
    r.channel_results.map((c, i) => '<option value="' + i + '"' + (i === index ? ' selected' : '') +
      '>' + esc(c.label) + '</option>').join("") +
    '<option value="-1"' + (index === -1 ? ' selected' : '') + '>' + combinedHeatLabel(r) + '</option></select></label>';
}
function currentHeat(r) {
  if (heatChannel === -1 && r.channel_results.length > 1) {
    // The engine averages channel powers before conversion to dB.
    return {label: combinedHeatLabel(r), heat_db: r.heat.db, mel_db: r.heat.mel_db};
  }
  if (r.channel_results.length === 1) return r.channel_results[0];
  return r.channel_results[Math.min(heatChannel, r.channel_results.length - 1)];
}

function pairReason(evidence) {
  return evidence.candidate_reason === "different_winners" ? "원본·감쇠본의 1위가 다름" : "두 후보의 점수가 비슷함";
}

function keyLabel(evidence) {
  if (evidence?.candidates?.length) return evidence.candidates.join(" / ") + " · " + pairReason(evidence);
  return evidence?.key || "추정 보류";
}

function stats(r) {
  const s = r.summary;
  const rates = r.pulse_candidates_bpm || [];
  const ambiguous = r.tempo_ambiguous === true;
  const tempoNote = [ambiguous ? "반속·배속 후보" : s.bpm == null ? "추정 보류" : "곡 전체 · 추정"];
  if (rates.length && !ambiguous) tempoNote.push("반복 후보 " + rates.map(x => num(x, 1)).join(" / ") + " BPM");
  if (r.key_grid?.tempo_source === "manual") tempoNote.push("구간 기준 " + num(r.key_grid.pulse_bpm, 1) + " BPM · 직접 지정");
  const evidence = r.key_evidence;
  const pair = evidence?.candidates || [];
  const keyValue = pair.length ? pair.map(k => '<span class="channel-level">' + esc(k) + '</span>').join("") : esc(s.key || "—");
  const keyNote = [pair.length ? pairReason(evidence) : s.key ? "곡 전체 · 추정" : "곡 전체 · 추정 보류"];
  if (evidence?.candidate_reason === "different_winners") {
    keyNote.push("원본 1위 " + esc(evidence.raw[0].key), "감쇠 1위 " + esc(evidence.harmonic[0].key));
  }
  const data = [
    ["Tempo", "bpm", ambiguous ? rates.map(x => '<span class="channel-level">' + num(x, 1) + ' <small>BPM</small></span>').join("") : num(s.bpm, 1), ambiguous ? "" : "BPM", tempoNote.join("<br>")],
    ["Key", "key", keyValue, "", keyNote.join("<br>")],
    ["RMS level", "rms", channelLevels(r, "rms_dbfs"), "", "Full recording · dBFS"],
    ["Centroid", "centroid", num(s.centroid, 0), "Hz", "Frame mean"]
  ];
  return '<div class="stats">' + data.map(([name, k, v, unit, txt], i) => '<div class="stat"><div class="stathead">' +
    name + info(k) + '</div><div class="statval">' + v + ' <small>' + unit + '</small></div><div class="statnote ' +
    (i < 2 ? "est" : "") + '">' + txt + '</div></div>').join("") + '</div>';
}

function sessionFiles() {
  return '<section class="card"><div class="cardhead"><h2>Session files</h2><span class="badge">' + state.files
    .length + '</span></div><div class="filebox">' + state.files.map(f => '<button class="fileitem ' + (active() ===
        f ? "active" : "") + '" data-file="' + f.id + '"><span class="fileicon">' + ico("audio") +
      '</span><span><strong>' + esc(fileTitle(f)) + '</strong><small>' + esc(f.raw.source.format) + ' · ' + num(f.raw
        .source.duration, 1) + ' s · ' + (f.demo ? "Demo" : "Upload") + '</small></span></button>').join("") + btn(
      "upload", "음원 추가", "plus", "btn fullbtn") + '</div></section>';
}

function settingsList() {
  const c = state.cfg;
  return '<section class="card"><div class="cardhead"><h2>Analysis settings</h2>' + ico("settings") +
    '</div><div class="cardbody"><dl class="dl">' + [
      ["Sample rate", num(c.sample_rate, 0) + " Hz"],
      ["FFT size", c.n_fft + " samples"],
      ["Hop length", c.hop_length + " samples"],
      ["Window", "Hann"],
      ["Channels", active().raw.channel_results.map(c => c.label).join(" / ")]
    ].map(([k, v]) => '<div><dt>' + k + '</dt><dd>' + v + '</dd></div>').join("") + '</dl>' + btn("settings", "설정 변경",
      "arrow", "plain smallaction") + '</div></section>';
}

function overview() {
  const f = active(),
    r = f.raw;
  return '<div class="overview-grid"><div class="stack">' + waveform(f) + stats(r) + graph("Spectrogram",
      "spectrogram", "overview-heat", () => drawHeat("overview-heat", r, "spectrogram", currentHeat(r)),
      heatSelector(r) + " · 시간별 주파수 대역의 평균 파워") + '</div><div class="stack">' + sessionFiles() + settingsList() +
    '<section class="card"><div class="cardhead"><h2>Listening notes</h2>' + ico("notes") +
    '</div><div class="cardbody"><p class="side-note">이 음원에서 들리는 밝기와 그루브를 기록해 보세요.</p>' + btn("goto-notes",
      "감상 기록 열기", "arrow", "plain smallaction") + '</div></section></div></div>';
}

function metricTrace(r, k, name, color, x = r.frames.t) {
  const v = k === "strength" ? r.frames.onset_strength : r.frames[k];
  return line(x, ["rms", "peak"].includes(k) ? dbs(v) : v, name, color);
}

function levelGraph(r) {
  const traces = r.channel_results.flatMap((c, i) => ["rms", "peak"].map(k => {
    const color = colors[i % colors.length];
    return line(r.frames.t, dbs(c.frames[k]), c.label + (k === "peak" ? " Peak" : " RMS"), color,
      {line: {color, dash: k === "peak" ? "dot" : "solid"}});
  }));
  return graph("RMS & sample peak", "rms", "levels", () => plot("levels", traces, "Time (s)", "Level (dBFS)"),
    "실선 RMS · 점선 샘플 피크 " + info("peak"));

}

function keyPanel(f) {
  const r = f.raw, grid = r.key_grid, regions = r.local_keys;
  if (!grid || !r.key_evidence) return '<p class="footnote">새 키 분석을 보려면 앱과 분석 엔진을 다시 열어 주세요.</p>';
  const region = f.keyRegion ?? -1;
  const evidence = regions[region] || r.key_evidence;
  const kinds = {whole:"곡 전체", intro:"첫 마디 전", "8_bars":"8마디", tail:"마지막 구간"};
  const span = v => num(v.start, 2) + '–' + num(v.end, 2) + '초';
  const rankCell = v => v ? '<td>' + esc(v.key) + '</td><td>' + num(v.r, 3) + '</td>' : '<td>—</td><td>—</td>';
  const ranks = Array.from({length: Math.max(evidence.raw.length, evidence.harmonic.length)}, (_, i) => '<tr><td>' + (i+1) + '</td>' + rankCell(evidence.raw[i]) +
    rankCell(evidence.harmonic[i]) + '</tr>');
  const meter = grid.meter ? grid.meter + (grid.meter_source === 'manual' ? ' · 직접 지정' : ' · 추정') : '박자표 추정 보류';
  const first = {estimated:'강세로 추정', first_beat:'첫 검출 박 기준', file_start:'파일 시작 기준', manual:'직접 지정'};
  const anchor = grid.anchor == null ? '' : ' · 첫 마디 ' + num(grid.anchor, 2) + '초 (' + first[grid.anchor_source] + ')';
  const setup = meter + (grid.pulse_bpm ? ' · ' + num(grid.pulse_bpm, 1) + ' BPM (' +
    (grid.meter?.endsWith('/8') ? '점4분음표' : grid.meter ? '4분음표' : '검출 박') +
    (grid.tempo_source === 'manual' ? ', 직접 지정)' : ', 추정)') : '') + anchor;
  const options = regions.map((v, i) => v.kind === 'whole' ? '' : '<option value="' + i + '"' +
    (region === i ? ' selected' : '') + '>' + kinds[v.kind] + ' · ' + span(v) + '</option>').join('');
  return '<section class="card topgap"><div class="cardhead"><h2>Key candidates ' + info("key") +
    '</h2><label>분석 구간 <select id="key-region"><option value="-1">곡 전체</option>' + options +
    '</select></label></div><div class="wrap"><p>대표 키　<strong>' + esc(keyLabel(evidence)) +
    '</strong></p><table id="key-ranks"><thead><tr><th>순위</th><th>원본</th><th>r</th><th>타악기 감쇠</th><th>r</th></tr></thead><tbody>' +
    (ranks.join('') || '<tr><td colspan="5">키 후보를 비교할 음정 정보가 부족합니다.</td></tr>') +
    '</tbody></table><p class="footnote">r은 음고 분포와 장·단조 프로필의 유사도입니다. 두 분석에서 같은 후보가 충분히 앞설 때 대표 키를 표시합니다.</p></div></section>' +
    '<section class="card topgap"><div class="cardhead"><h2>8마디 구간</h2>' + btn('keyGrid','구간 기준 설정','settings') +
    '</div><div class="wrap"><p id="key-grid-status">' + esc(setup) + '</p>' + (regions[0]?.kind === 'whole' ?
    '<p class="footnote">기준 박과 박자표가 있어야 8마디를 나눌 수 있어요. 알고 있는 값은 직접 입력할 수 있습니다.</p>' :
    '<table id="key-regions"><thead><tr><th>구간</th><th>시간</th><th>대표 키</th><th>원본 1위</th><th>감쇠 1위</th></tr></thead><tbody>' +
    regions.map(v => '<tr><td>' + kinds[v.kind] + '</td><td>' + span(v) + '</td><td>' + esc(keyLabel(v)) +
      '</td><td>' + esc(v.raw[0]?.key || '—') + '</td><td>' + esc(v.harmonic[0]?.key || '—') + '</td></tr>').join('') +
    '</tbody></table>') + '</div></section>';
}

function gridDialog() {
  const f = active(), g = f.grid || {};
  modal("HARMONY", "이 곡의 구간 기준",
    '<p class="help">단순박자는 4분음표, 6/8·9/8·12/8은 점4분음표 한 개를 한 박으로 셉니다. 입력한 값은 이 곡의 구간 분석에 적용됩니다.</p><div class="formgrid">' +
    field("박자표", '<select id="grid-meter"><option value="auto">자동 추정</option>' +
      opts(["2/4","3/4","4/4","6/8","9/8","12/8"], g.meter) + '</select>') +
    field("기준 BPM", '<input id="grid-bpm" type="number" min="20" max="400" step="any" placeholder="자동" value="' + (g.pulse_bpm ?? '') + '">') +
    field("첫 마디 시작 (초)", '<input id="grid-anchor" type="number" min="0" step="any" placeholder="자동" value="' + (g.downbeat ?? '') + '">') +
    '</div>' + btn("applyGrid", "구간 다시 분석", "settings", "primary"));
}

async function applyGrid() {
  const f = active(), grid = {meter: $("grid-meter").value};
  for (const [id, property] of [["grid-bpm","pulse_bpm"], ["grid-anchor","downbeat"]]) {
    const input = $(id);
    if (!input.reportValidity()) return;
    if (input.value !== '') grid[property] = input.valueAsNumber;
  }
  if (grid.downbeat >= f.raw.source.duration) { toast("첫 마디 시작은 곡 길이보다 짧아야 합니다."); return; }
  $("dialog").close();
  await busy("이 곡의 구간 다시 분석 중…", async () => {
    const raw = await measured(f, state.cfg, false, grid);
    const norm = state.normalized ? await measured(f, state.cfg, true, grid) : null;
    Object.assign(f, {grid, raw, norm, keyRegion:-1});
    render();
  });
}

function audioPage() {
  const f = active(),
    r = f.raw,
    s = r.summary;
  let body = "";
  if (state.tab === "Time") {
    body = '<div class="two">' + levelGraph(r) + graph("Zero crossing rate", "zcr", "zcr", () => plot("zcr", [
      metricTrace(r, "zcr", "ZCR", colors[1])
    ], "Time (s)", "Crossings / sample interval")) + '</div>';
  } else if (state.tab === "Frequency") {
    body = '<div class="two">' + graph("Magnitude spectrum", "spectrum", "spectrum", () => spectrum("spectrum", [
      r])) + graph("Spectrogram", "spectrogram", "stft", () => drawHeat("stft", r, "spectrogram", currentHeat(r)), heatSelector(r)) + graph(
        "Mel spectrogram", "mel", "mel", () => drawHeat("mel", r, "mel", currentHeat(r)), currentHeat(r).label) + graph("Spectral descriptors", "centroid",
        "descriptors", () => plot("descriptors", ["centroid", "bandwidth", "rolloff"].map((k, i) => metricTrace(r, k,
          metricNames[k], colors[i])), "Time (s)", "Frequency (Hz)"), "Spectral bandwidth " + info("bandwidth") +
        "　85% roll-off " + info("rolloff")) + '</div>';
  } else if (state.tab === "Rhythm") {
    const event = (x, y, name, color) => ({
      type: "scatter",
      mode: "markers",
      x,
      y: x.map(() => y),
      name,
      marker: {
        color,
        size: 8,
        symbol: "line-ns-open"
      }
    });
    body = '<div class="two">' + graph("Onset strength", "strength", "strength", () => plot("strength", [metricTrace(
      r, "strength", "Onset strength", colors[0])], "Time (s)", "Positive log-mel flux")) + graph("Detected events",
      "onsets", "events", () => plot("events", [event(r.onsets, 1, "Onsets", colors[0]), event(r.beats, 0, "Beats",
        colors[1])], "Time (s)", "", {
        yaxis: {
          tickvals: [0, 1],
          ticktext: ["Beat", "Onset"],
          range: [-.5, 1.5]
        }
      }), r.onsets.length + " onsets · " + r.beats.length + " beats " + info("beats") + "　" + num(s.onset_density,
        2) + " onsets/s " + info("density")) + graph("Inter-beat tempo", "bpm", "local-bpm", () => plot("local-bpm",
      [line(r.beats.slice(1), r.beats.slice(1).map((v, i) => 60 / (v - r.beats[i])), "Beat interval", colors[1])],
      "Time (s)", "BPM"), "인접한 추정 박 사이의 시간 간격으로 환산한 템포") + '</div>';
  } else {
    body = '<div class="two">' + graph("Chromagram", "chroma", "chroma", () => drawHeat("chroma", r, "chroma")) +
      graph("Pitch class distribution", "pitch", "pitch", () => bars("pitch", [r], "pitch")) +
      '</div>' + keyPanel(f);
  }
  return '<div class="toolbar">' + fileSelect() + tag("원본 레벨") + ' ' + btn("export", "분석 내보내기", "download") +
    '</div>' + waveform(f) + '<div class="topgap">' + stats(r) + '</div><div class="tabs">' + ["Time", "Frequency",
      "Rhythm", "Harmony"
    ].map(t => '<button class="' + (t === state.tab ? "active" : "") + '" data-tab="' + t + '">' + t + '</button>')
    .join("") + '</div>' + body + '<p class="footnote">원본 길이 ' + info("duration") + ' · 원본 샘플레이트 ' + info("rate") +
    ' · 원본 채널 ' + info("channels") + '　|　분석 ' + r.settings.sample_rate + ' Hz · FFT ' + r.settings.n_fft + ' · hop ' +
    r.settings.hop_length + ' · Hann</p>';
}

function selectedFiles() {
  return state.files.filter(f => state.selected.has(f.id))
}
const currentCompare = () => selectedFiles().map(f => state.normalized ? f.norm : f.raw);
const comparisonRows = [
  ["Tempo · est.", "bpm", "bpm", "BPM", 1],
  ["Key · est.", "key", "key", "", 0],
  ["RMS level", "rms", "rms_dbfs", "dBFS", 2],
  ["Sample peak", "peak", "peak_dbfs", "dBFS", 2],
  ["Spectral centroid", "centroid", "centroid", "Hz", 0],
  ["Spectral bandwidth", "bandwidth", "bandwidth", "Hz", 0],
  ["Spectral roll-off", "rolloff", "rolloff", "Hz", 0],
  ["Onset density", "density", "onset_density", "회/s", 2]
];

function comparisonTable(rs) {
  return '<div class="wrap"><table><thead><tr><th>지표</th>' + rs.map(r => '<th>' + esc(r.name) + '</th>').join("") +
    '</tr></thead><tbody>' + comparisonRows.map(([name, term, k, unit, d]) => '<tr><th>' + name + ' ' + info(term) +
      '</th>' + rs.map(r => '<td>' + (k === "key" ? esc(keyLabel(r.key_evidence || r.summary)) : k === "bpm" && r.tempo_ambiguous ? r.pulse_candidates_bpm.map(v => num(v,d)).join(" / ") : k.endsWith("dbfs") ? channelLevels(r, k) : num(r.summary[k], d)) + ' ' + unit + '</td>').join("") + '</tr>').join("") + ['duration',
      'gain'
    ].map(k => '<tr><th>' + (k === "duration" ? "Duration (s)" : "Applied gain (dB)") + '</th>' + rs.map(r => '<td>' +
      num(k === "duration" ? r.source.duration : r.settings.applied_gain_db, 2) + '</td>').join("") + '</tr>').join(
      "") + '</tbody></table></div>';
}

function comparison() {
  const rs = currentCompare(),
    chosen = rs.length;
  const selection = '<section class="card"><div class="cardbody"><div class="row spread"><strong>비교할 음원</strong>' +
    btn("reference", "필터 처리 예제 추가", "plus") + '</div><div class="chips topgap">' + state.files.map(f =>
      '<label class="chip"><input type="checkbox" data-choose="' + f.id + '" ' + (state.selected.has(f.id) ?
        "checked" : "") + '>' + esc(f.file.name) + '</label>').join("") +
    '</div><div class="row topgap"><label class="row">음량 기준 <select id="normalize"><option value="raw">원본 레벨</option><option value="normalized" ' +
    (state.normalized ? "selected" : "") + '>피크 정규화 (−1 dBFS)</option></select></label>' + tag(state.cfg.sample_rate +
      ' Hz · FFT ' + state.cfg.n_fft + ' · hop ' + state.cfg.hop_length) +
    '</div><p class="footnote">채널을 유지한 채 같은 샘플레이트로 비교합니다. 정규화 시 파일의 가장 높은 채널 피크를 기준으로 모든 채널에 같은 게인을 적용합니다.</p></div></section>';
  if (chosen < 2) return selection + '<p class="footnote">두 개 이상의 음원을 선택하세요. 현재 ' + chosen + '개를 선택했습니다.</p>';
  const metric = state.metric;
  return '<div class="stack">' + selection + graph("Spectrum overlay", "spectrum", "overlay", () => spectrum(
      "overlay", rs), state.normalized ? "피크 정규화 · 파일별 −1 dBFS" : "원본 레벨 · 추가 게인 없음") +
    '<section class="card"><div class="cardhead"><h2>Measurement table</h2>' + btn("export-compare", "비교 내보내기",
      "download", "textbtn") + '</div>' + comparisonTable(rs) + '</section><div class="two">' + graph(
      "Frequency distribution", "bands", "bands", () => bars("bands", rs, "bands")) + graph(
      "Pitch class distribution", "pitch", "pitches", () => bars("pitches", rs, "pitch")) +
    '</div><div class="row"><select id="cmp-metric">' + Object.keys(metricNames).map(k => '<option value="' + k +
      '" ' + (k === metric ? "selected" : "") + '>' + metricNames[k] + '</option>').join("") +
    '</select><select id="axis"><option value="seconds">절대 시간 (초)</option><option value="percent" ' + (state.axis ===
      "percent" ? "selected" : "") + '>상대 진행률 (%)</option></select></div>' + graph("Time comparison", metric,
      "timecmp", () => plot("timecmp", rs.flatMap((r, i) => {
        const x = state.axis === "percent" ? r.frames.t.map(t => 100 * t / r.source.duration) : r.frames.t;
        const color = colors[i % colors.length];
        if (metric !== "rms" && metric !== "peak") return [metricTrace(r, metric, r.name, color, x)];
        return r.channel_results.map((c, j) => line(x, dbs(c.frames[metric]), r.name + " · " + c.label, color,
          {line: {color, dash: j % 2 ? "dash" : "solid"}}));
      }), state.axis ===
        "percent" ? "Progress (%)" : "Time (s)", ["rms", "peak"].includes(metric) ? "Level (dBFS)" : metric ===
        "strength" ? "Positive flux" : metric === "zcr" ? "Crossings / sample interval" : "Frequency (Hz)"), state
      .axis === "percent" ? "각 파일의 전체 길이를 100%로 표시합니다. 같은 위치가 같은 박이나 같은 절을 뜻하지는 않습니다." :
      "각 파일의 시작을 0초에 맞추며 짧은 파일의 선은 해당 파일의 끝에서 멈춥니다.") + '</div>';
}
const field = (label, html) => '<label class="field">' + label + html + '</label>';

function oscForm(id, p) {
  const controls = [
    ["Frequency (Hz)", "frequency", 10, 10000, 1],
    ["Amplitude (FS)", "amplitude", 0, 1, .01],
    ["Phase (°)", "phase", -360, 360, 1]
  ];
  return '<div class="formgrid">' + field("Waveform", '<select id="' + id + '-shape">' + opts(["sine", "square",
      "triangle", "sawtooth", "noise"
    ], p.shape) + '</select>') + controls.map(([title, k, min, max, step]) => field(title, '<input id="' + id + '-' +
      k + '" type="number" min="' + min + '" max="' + max + '" step="' + step + '" value="' + p[k] + '" required>'))
    .join("") + '</div>';
}

function experimentPage() {
  const p = exParams,
    e = state.exp;
  let result = "";
  if (e) {
    const rs = e.pair.map(v => v.result);
    result = '<div class="two">' + e.pair.map((v, i) => '<section class="card"><div class="cardhead"><h2>' + v.result
        .name + '</h2></div><div class="cardbody"><audio controls class="audition" src="data:audio/wav;base64,' + v
        .audio + '"></audio><p class="playback-message" role="status" hidden></p></div></section>').join("") + '</div><div class="footnote">위 플레이어에 적용한 공통 재생 보정 ' + num(e
        .audition_gain_db, 2) + ' dB · 아래 측정값은 보정 전 신호 기준</div><div class="two">' + graph("Time waveform", "wave",
        "exp-wave", () => plot("exp-wave", rs.map((r, i) => line(e.detail[i].t, e.detail[i].x, r.name, colors[i])),
          "Time (ms)", "Amplitude (FS)"), "처음 25 ms의 개별 샘플") + graph("Spectrum A/B", "spectrum", "exp-spectrum", () =>
        spectrum("exp-spectrum", rs)) +
      '</div><section class="card topgap"><div class="cardhead"><h2>Before / after</h2>' + btn("export-exp",
        "실험 내보내기", "download", "textbtn") + '</div>' + comparisonTable(rs) + '</section>';
  }
  return '<div class="stack"><form id="experiment-form" class="card"><div class="cardhead"><h2>Signal generator</h2>' +
    tag(state.cfg.sample_rate + ' Hz') + '</div><div class="cardbody"><h3 class="subhead">Signal A</h3>' + oscForm(
      "a", p.a) + '<label class="chip topgap"><input id="mix" type="checkbox" ' + (p.mix ? "checked" : "") +
    '>두 번째 신호 합성 (A + B)</label><div id="osc-b" class="topgap" ' + (p.mix ? "" : "hidden") + '>' + oscForm("b", p.b) +
    '</div><h3 class="topgap">Processing</h3><div class="formgrid">' + field("Duration (s)",
      '<input required type="number" id="duration" min=".1" max="10" step=".1" value="' + p.duration + '">') + field(
      "Filter", '<select id="filter">' + opts(["off", "lowpass", "highpass"], p.filter) + '</select>') + field(
      "Cutoff (Hz)", '<input required type="number" id="cutoff" min="1" max="' + (state.cfg.sample_rate / 2 - 1) +
      '" step="1" value="' + p.cutoff + '">') + field("Gain (dB)",
      '<input required type="number" id="gain" min="-48" max="24" step=".1" value="' + p.gain + '">') +
    '</div><p class="help">처리 순서　합성 → 4차 Butterworth 필터 → 게인. 백색소음은 고정 시드를 사용하며 주파수와 위상이 적용되지 않습니다.</p><button type="submit" class="primary">' +
    ico("play") + '실험 실행</button></div></form>' + (e ?
      '<div class="row spread"><h2 class="sectiontitle">Experiment results</h2>' + tag("마지막 실행 결과") + '</div>' +
      result : "") + '</div>';
}

function localNotes() { return noteStore; }
const beatUnits = {"": "미지정", quarter: "4분음표", dotted_quarter: "점4분음표", half: "2분음표", eighth: "8분음표"};

function referenceCard(r, note) {
  const ref = note?.reference;
  const pulses = r.tempo_ambiguous ? r.pulse_candidates_bpm : [r.summary.bpm];
  const tempo = pulses.filter(Number.isFinite).map(v => num(v, 1)).join(" / ");
  const unitOptions = Object.entries(beatUnits).map(([value, name]) =>
    '<option value="' + value + '" ' + (value === ref?.beat_unit ? "selected" : "") + '>' + name + '</option>').join("");
  return '<section class="card topgap"><div class="cardhead"><h2>제작자 기준값</h2></div><div class="cardbody">' +
    '<p class="help">알고 있는 항목만 입력하세요. 같은 파일의 자동 추정과 함께 저장해 정확도를 검증할 수 있습니다.</p><div class="formgrid">' +
    field("제작 시 BPM", '<input type="number" step="any" min="0" id="reference-bpm" placeholder="미입력" value="' + esc(ref?.bpm ?? "") + '">') +
    field("BPM의 한 박", '<select id="reference-unit">' + unitOptions + '</select>') +
    field("곡 전체 조성", '<select id="reference-key"><option value="">미입력</option>' + opts(r.key_evidence.key_names, ref?.key) + '</select>') +
    '</div><p class="footnote">앱 추정　템포 ' + (tempo ? tempo + ' BPM' : '추정 보류') +
    '　·　조성 ' + esc(keyLabel(r.key_evidence)) + '</p><div class="row topgap">' +
    btn("save-reference", "기준값 저장", "notes", "primary") +
    (Object.values(localNotes()).some(n => n.reference) ? btn("export-references", "저장한 기준값 모음 JSON", "download") : "") +
    '</div></div></section>';
}

function readReference() {
  const input = $("reference-bpm");
  const bpm = input.value === "" ? null : input.valueAsNumber;
  if (input.validity.badInput || (bpm !== null && (!Number.isFinite(bpm) || bpm <= 0))) {
    input.focus();
    throw new Error("BPM에는 0보다 큰 숫자를 입력하세요.");
  }
  const key = $("reference-key").value || null;
  return bpm === null && key === null ? null : {bpm, beat_unit: bpm === null ? null : $("reference-unit").value || null, key};
}

function exportReferences() {
  const records = Object.values(localNotes()).filter(n => n.reference).map(n => ({
    file: n.file, sha256: n.sha256, reference: n.reference, estimates: n.estimates, settings: n.settings, saved_at: n.saved_at
  }));
  return copyJson("music-analysis-lab-references.json", {schema_version: 1, records});
}

function notes() {
  const f = active(),
    r = f.raw,
    n = localNotes()[r.sha256];
  return '<div class="toolbar">' + fileSelect() + '</div>' + waveform(f) + referenceCard(r, n) +
    '<div class="two topgap"><section class="card"><div class="cardhead"><h2>Listening impressions</h2>' + tag(
    "1–7") +
    '</div><div class="cardbody"><p class="help">1은 약하게, 7은 강하게 느낀 정도입니다. 슬라이더를 움직이거나 숫자를 클릭해 해당 항목을 평가하세요.</p>' +
    noteLabels.map(k => {
      const v = n?.ratings[k];
      return '<div class="score"><label for="rate-' + k + '">' + k + '</label><input type="range" id="rate-' + k +
        '" min="1" max="7" value="' + (v ?? 4) + '" data-rated="' + (v != null) +
        '"><button class="plain score-value" data-rate="' + k + '" aria-label="' + k + ' 현재 점수 선택">' + (v ?? "—") +
        '</button></div>'
    }).join("") + '<label class="field topgap">자유 메모<textarea id="memo" placeholder="어떤 소리와 구간에서 그렇게 느꼈나요?">' + esc(n
      ?.memo || "") + '</textarea></label><div class="row topgap">' + btn("save-note", "로컬에 저장", "notes", "primary") +
    btn("download-note", "JSON 저장", "download") + '</div><p class="footnote">' + (n ? "최근 저장 " + esc(n.saved_at) :
      "이 Mac에 저장됩니다. 미평가 항목은 비워 둡니다.") +
    '</p></div></section><section class="card"><div class="cardhead"><h2>Measured features</h2></div>' +
    comparisonTable([r]) +
    '<div class="cardbody"><p class="help">같은 파일에서 얻은 측정값입니다. 한 번의 감상으로 지표와 인상 사이의 상관관계나 인과관계를 판단할 수 없습니다.</p></div></section></div>';
}

function getNote() {
  const f = active();
  const ratings = Object.fromEntries(noteLabels.map(k => [k, $("rate-" + k).dataset.rated === "true" ? +$("rate-" + k)
    .value : null
  ]));
  return {
    file: f.file.name,
    sha256: f.raw.sha256,
    ratings,
    scale: [1, 7],
    memo: $("memo").value,
    saved_at: new Date().toISOString(),
    settings: f.raw.settings,
    reference: readReference(),
    estimates: {
      bpm: f.raw.summary.bpm, tempo_ambiguous: f.raw.tempo_ambiguous, pulse_candidates_bpm: f.raw.pulse_candidates_bpm,
      key: f.raw.key_evidence.key, key_candidates: f.raw.key_evidence.candidates, key_candidate_reason: f.raw.key_evidence.candidate_reason
    },
    measurements: f.raw.summary,
    channel_levels: f.raw.channel_results.map(({label, rms_dbfs, peak_dbfs}) => ({label, rms_dbfs, peak_dbfs}))
  };
}

const glossaryGroups = [
  ["파일 기본 정보", ["duration", "rate", "channels"]],
  ["파형과 레벨", ["wave", "peak", "rms", "zcr"]],
  ["주파수 그래프", ["spectrum", "spectrogram", "mel"]],
  ["주파수 분포 지표", ["bands", "centroid", "bandwidth", "rolloff"]],
  ["리듬과 템포", ["strength", "onsets", "density", "beats", "bpm"]],
  ["음이름과 조성", ["chroma", "pitch", "key"]]
];

function glossary() {
  const groups = glossaryGroups.map(([title, keys]) => {
    const rows = keys.map(key => {
      const [name, koreanName] = terms[key];
      return '<button class="termcard" data-info="' + key + '"><span><strong>' + name +
        '</strong><small>' + koreanName + '</small></span>' + ico("arrow") + '</button>';
    }).join("");
    const id = "group-" + keys[0];
    return '<section class="termgroup" aria-labelledby="' + id + '"><h2 class="sectiontitle" id="' +
      id + '">' + title + '</h2><div class="termlist">' + rows + '</div></section>';
  }).join("");
  return '<div class="toolbar"><label class="field">지표 검색<input id="term-search" type="search" placeholder="예: 밝기, Spectral, RMS"></label></div>' +
    '<div class="glossary-groups" id="terms">' + groups + '</div><p class="muted" id="no-terms" role="status" hidden>검색 결과가 없습니다.</p>';
}

function filterGlossary(value) {
  const query = value.trim().toLowerCase();
  let visibleGroups = 0;
  for (const group of $("terms").children) {
    const matchesTitle = group.querySelector("h2").textContent.includes(query);
    let matches = 0;
    for (const row of group.querySelectorAll(".termcard")) {
      const visible = matchesTitle || terms[row.dataset.info].flat().join(" ").toLowerCase().includes(query);
      row.hidden = !visible;
      if (visible) matches++;
    }
    group.hidden = matches === 0;
    if (matches) visibleGroups++;
  }
  $("no-terms").hidden = visibleGroups > 0;
}

let playStatus = {playing:false, time:0, token:null};
function syncPlayer() {
  if (!$("play") || !active()) return;
  const current = playStatus.token === active().file.token ? playStatus : {playing:false, time:0};
  $("play").innerHTML = ico(current.playing ? "pause" : "play");
  $("play").setAttribute("aria-label", current.playing ? "일시 정지" : "재생");
  $("seek").value = current.time;
  $("time").textContent = sec(current.time) + " / " + sec(active().raw.source.duration);
}
let media = null;
let mediaURL = null;
let mediaToken = null;
let endAt = null;
const watches = new WeakMap();
const stallMessage = "재생 위치가 3.5초 동안 움직이지 않아 일시 정지했습니다. 다시 재생해 주세요.";
function playbackMessage(audio, message) {
  const box = audio === media ? document.querySelector(".hero .playback-message") :
    audio.closest(".cardbody")?.querySelector(".playback-message");
  if (box) { box.textContent=message; box.hidden=!message; }
}
function unwatch(audio) {
  clearInterval(watches.get(audio)); watches.delete(audio);
}
// play() may never settle when a HAL driver cannot start. Measure media time instead.
function watchPlayback(audio) {
  unwatch(audio);
  playbackMessage(audio, "");
  let previous=audio.currentTime, lastProgress=performance.now();
  const timer=setInterval(() => {
    if (audio !== media && !audio.isConnected) { unwatch(audio); return; }
    const time = audio.currentTime;
    if (Number.isFinite(time) && (!Number.isFinite(previous) || Math.abs(time-previous) > 0.01)) {
      previous=time; lastProgress=performance.now();
    } else if (performance.now()-lastProgress >= 3500) {
      unwatch(audio); audio.pause();
      playbackMessage(audio, stallMessage);
      if (audio === media) drawMediaTime(audio, mediaToken);
    }
  }, 250);
  watches.set(audio,timer);
}
document.addEventListener("play", event => {
  if (event.target.matches?.("audio.audition")) watchPlayback(event.target);
}, true);
for (const eventName of ["pause", "ended"]) {
  document.addEventListener(eventName, event => {
    if (event.target.matches?.("audio.audition") && event.target.paused) unwatch(event.target);
  }, true);
}
let mediaRequest = 0;
function clearMedia() {
  mediaRequest++;
  if (media) {
    unwatch(media); media.pause();
    media.removeAttribute("src");
    media.load();
    media = null;
  }
  if (mediaURL) URL.revokeObjectURL(mediaURL);
  mediaURL = null; mediaToken = null; endAt = null;

}
function attachPlayer() {
  if (!$("play") || (mediaToken && active()?.file.token !== mediaToken)) {
    clearMedia(); playStatus={playing:false,time:0,token:null};
  }
  syncPlayer();
}
function drawMediaTime(audio, token) {
  if (media !== audio) return;
  if (endAt != null && audio.currentTime >= endAt) {
    const end=endAt; endAt=null; audio.pause(); audio.currentTime=end;
  }
  const time = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
  playStatus={playing:!audio.paused,time,token}; syncPlayer();
}
async function loadMedia(file, pcm = false) {
  if (!pcm && media && mediaToken === file.token) return media;
  clearMedia();
  const request=mediaRequest;
  mediaToken=file.token;
  const token=pcm ? await native("preparePCM", {token:file.token}) : file.token;
  const parts=[];
  let offset=0;
  while (true) {
    const packet=await native("readMedia",{token,offset});
    if (request !== mediaRequest) throw Error("다른 음원이 선택되었습니다.");
    if (!packet.length) break;
    const buffer=Uint8Array.from(atob(packet.data), c=>c.charCodeAt(0));
    parts.push(buffer); offset+=buffer.length;
    if (buffer.length < 1024*1024) break;
  }
  const extension=pcm ? "wav" : file.name.split(".").pop().toLowerCase();
  const type={mp3:"audio/mpeg",wav:"audio/wav",flac:"audio/flac",aif:"audio/aiff",aiff:"audio/aiff",ogg:"audio/ogg"}[extension] || "application/octet-stream";
  mediaURL=URL.createObjectURL(new Blob(parts,{type}));
  const audio=new Audio(mediaURL);
  media=audio;
  for(const event of ["play","pause","timeupdate","ended","seeked"]) audio.addEventListener(event,()=>drawMediaTime(audio,file.token));
  for (const eventName of ["pause", "ended"]) {
    audio.addEventListener(eventName, () => { if (audio.paused) unwatch(audio); });
  }
  return audio;
}
async function startAudio(startTime, end=null) {
  const file=active().file;
  async function playSource(pcm) {
    const audio=await loadMedia(file, pcm);
    if (active()?.file.token !== file.token || !$("play")) return;
    if (Number.isFinite(startTime)) audio.currentTime=startTime;
    endAt=end;
    watchPlayback(audio);
    try { await audio.play(); }
    catch (error) {
      unwatch(audio);
      if (error.name === "AbortError" || audio !== media) return;
      throw error;
    }
  }
  try { await playSource(false); }
  catch (error) {
    if (active()?.file.token !== file.token || !$("play")) return;
    if (error.name === "NotSupportedError" || [3,4].includes(media?.error?.code)) await playSource(true);
    else throw error;
  }
}
async function seekAudio(time) {
  const f=active().file, audio=await loadMedia(f);
  endAt=null; audio.currentTime=time; drawMediaTime(audio,f.token);
}

function render() {
  selection = null;
  drawJobs = [];
  $("crumb").textContent = pages[state.page];
  $("nav").innerHTML = Object.entries(pages).map(([k, v]) => (k === "book" ? '<div class="nav-rule"></div>' : "") +
    '<button data-page="' + k + '" class="navitem ' + (state.page === k ? "active" : "") + '" ' + (state.page ===
      k ? 'aria-current="page"' : "") + '>' + ico(k) + v + '</button>').join("");
  document.querySelectorAll(".js-plotly-plot").forEach(el => Plotly.purge(el));
  const empty = !active() && ["overview", "audio", "notes"].includes(state.page);
  $("main").innerHTML = head() + (empty ? '<div class="card cardbody"><p>음원을 추가하거나 시연용 WAV를 열어 분석을 시작하세요.</p>' + btn(
    "demo", "시연용 WAV 열기", "audio") + '</div>' : ({
    overview,
    audio: audioPage,
    compare: comparison,
    lab: experimentPage,
    notes,
    book: glossary
  })[state.page]());
  for (const job of drawJobs) job();
  attachPlayer();
}

function modal(tag, title, html) {
  $("dialog-tag").textContent = tag;
  $("dialog-body").innerHTML = '<h2>' + esc(title) + '</h2>' + html;
  if (!$("dialog").open) $("dialog").showModal();
}

function showTerm(k) {
  const [name, korean, concept, formula, unit, use, plain, cautions, reference] = terms[k];
  modal("METRIC GUIDE", name,
    '<p class="muted">' + esc(korean) + ' · ' + esc(unit) + '</p>' +
    '<h3>개념</h3><p>' + esc(concept) + '</p>' +
    '<h3>계산 원리</h3><pre>' + esc(formula) + '</pre><p>' + formulaSymbols[k].map(esc).join('<br>') + '</p>' +
    '<h3>음악 제작 시</h3><p>' + esc(use) + '</p>' +
    '<h3>쉽게 말해서</h3><p>' + esc(plain) + '</p>' +
    '<h3>해석 시 주의</h3><p>' + cautions.map(esc).join('<br>') + '</p>' +
    (reference ? '<p class="topgap"><a class="metric-reference" href="' + docURL(reference) +
      '" target="_blank" rel="noopener noreferrer">librosa 공식 문서 ↗</a></p>' : ''));
}

function settingsDialog() {
  const c = state.cfg;
  modal("ANALYSIS PARAMETERS", "분석 설정",
    '<p class="help">원본 채널을 유지해 레벨과 스펙트럼을 분석합니다. BPM은 채널 파워를 종합해 추정하고, 대표 키는 원본과 타악기 감쇠본의 후보를 비교합니다.</p><div class="formgrid">' + field("Sample rate (Hz)",
      '<select id="cfg-sr">' + opts([22050, 44100, 48000], c.sample_rate) + '</select>') + field("FFT size",
      '<select id="cfg-fft">' + opts([1024, 2048, 4096], c.n_fft) + '</select>') + field("Hop length",
      '<select id="cfg-hop">' + opts([256, 512, 1024], c.hop_length) + '</select>') +
    '</div><p class="footnote">주파수 빈 간격 = 샘플레이트 ÷ FFT 크기<br>시간 간격 = Hop length ÷ 샘플레이트</p>' + btn("apply", "변경 적용",
      "settings", "primary"));
}
async function applySettings() {
  const cfg = {
    sample_rate: +$("cfg-sr").value,
    n_fft: +$("cfg-fft").value,
    hop_length: +$("cfg-hop").value
  };
  $("dialog").close();
  await busy("공통 설정으로 다시 분석 중…", async () => {
    const updates = [];
    for (const f of state.files) {
      const raw = await measured(f, cfg);
      const norm = state.normalized ? await measured(f, cfg, true) : null;
      updates.push({
        f,
        raw,
        norm
      })
    }
    for (const u of updates) Object.assign(u.f, {
      raw: u.raw,
      norm: u.norm
    });
    state.cfg = cfg;
    state.exp = null;
    render();
  });
}

async function saveFile(name, data) {
  try { await native("save", {name, text:data}); }
  catch (err) { toast(err.message || String(err)); }
}
const copyJson = (name, data) => saveFile(name, JSON.stringify(data, null, 2), "application/json");
const csvCell = v => '"' + String(v ?? "").replaceAll('"', '""') + '"';

function csv(rows) {
  return "\uFEFF" + rows.map(row => row.map(csvCell).join(",")).join("\r\n")
}

function exportMenu(type) {
  const rs = type === "compare" ? currentCompare() : type === "exp" ? state.exp.pair.map(v => v.result) : [active()
    .raw
  ];
  const pack = {
    schema: 2,
    exported_at: new Date().toISOString(),
    time_axis: type === "compare" ? state.axis : "seconds",
    results: rs
  };
  if (type === "exp") Object.assign(pack, {
    experiment: state.exp.parameters,
    audition_gain_db: state.exp.audition_gain_db
  });
  modal("EXPORT", "분석 내보내기",
    '<p class="help">JSON은 설정, 측정값, 이벤트, 표시용 행렬을 포함합니다. CSV는 요약표 또는 프레임별 시계열로 저장합니다. 그래프 오른쪽의 다운로드 버튼으로 PNG를 저장하세요.</p><div class="row">' +
    ["JSON", "Summary CSV", "Frames CSV"].map((x, i) => '<button class="btn" id="export-' + i + '">' + x +
      '</button>').join("") + '</div>');
  const stem = type === "audio" ? fileTitle(active()) : type;
  $("export-0").onclick = () => copyJson(stem + ".json", pack);
  const meta = ["name", "sha256", "duration_s", "source_rate_hz", "channels", "analysis_sr_hz", "n_fft", "hop_length",
    "normalized", "applied_gain_db"
  ];
  const flat = r => [r.name, r.sha256, r.source.duration, r.source.source_rate, r.source.channels, r.settings
    .sample_rate, r.settings.n_fft, r.settings.hop_length, r.settings.normalize, r.settings.applied_gain_db
  ];
  const labels = [...new Set(rs.flatMap(r => r.channel_results.map(c => c.label)))];
  const channelsFor = r => labels.map(label => r.channel_results.find(c => c.label === label));
  $("export-1").onclick = () => {
    const keys = Object.keys(rs[0].summary);
    saveFile(stem + "-summary.csv", csv([
      [...meta, ...keys, ...labels.flatMap(l => [l + "_rms_dbfs", l + "_peak_dbfs"])],
      ...rs.map(r => [...flat(r), ...keys.map(k => r.summary[k]), ...channelsFor(r).flatMap(c => [c?.rms_dbfs, c?.peak_dbfs])])
    ]), "text/csv;charset=utf-8")
  };
  $("export-2").onclick = () => {
    const rows = [
      ["name", "sha256", "normalized", "sr_hz", "fft", "hop", "time_s", "rms_fs", "sample_peak_fs", "zcr_ratio",
        "centroid_hz", "bandwidth_hz", "rolloff_hz", "onset_strength",
        ...labels.flatMap(l => [l + "_rms_fs", l + "_peak_fs"])
      ]
    ];
    for (const r of rs) {
      const channels = channelsFor(r);
      r.frames.t.forEach((t, i) => rows.push([r.name, r.sha256, r.settings.normalize, r.settings
      .sample_rate, r.settings.n_fft, r.settings.hop_length, t, ...["rms", "peak", "zcr", "centroid",
        "bandwidth", "rolloff", "onset_strength"
      ].map(k => r.frames[k][i]), ...channels.flatMap(c => [c?.frames.rms[i], c?.frames.peak[i]])
      ]));
    }
    saveFile(stem + "-frames.csv", csv(rows), "text/csv;charset=utf-8");
  };
}
async function runLab() {
  const signal = id => ({
    shape: $(id + "-shape").value,
    frequency: +$(id + "-frequency").value,
    amplitude: +$(id + "-amplitude").value,
    phase: +$(id + "-phase").value
  });
  exParams = {
    a: signal("a"),
    b: signal("b"),
    duration: +$("duration").value,
    filter: $("filter").value,
    cutoff: +$("cutoff").value,
    gain: +$("gain").value,
    mix: $("mix").checked
  };
  await busy("신호 생성 및 A/B 분석 중…", async () => {
    state.exp = await compute("experiment", {parameters:exParams, settings:state.cfg});
    render()
  });
}

function navigate(page) {
  state.page = page;
  render();
  window.scrollTo(0, 0)
}
async function play() {
  if (playStatus.playing && playStatus.token===active().file.token) {
    media?.pause();
  } else await startAudio(null);
}
const actions = {
  keyGrid: gridDialog,
  applyGrid,
  upload: async () => { const files = await native("choose"); await window.receiveAudioFiles(files); },
  settings: settingsDialog,
  apply: applySettings,
  play,
  "play-segment": async () => {
    if (selection) await startAudio(selection[0],selection[1]);
  },
  "clear-segment": () => {
    selection = null;
      $("segment").hidden = true;
    render()
  },
  "goto-notes": () => navigate("notes"),
  demo: () => busy("시연용 WAV 분석 중…", async () => {
    await addDemo(0);
    render()
  }),
  reference: () => busy("레퍼런스 분석 중…", async () => {
    await addDemo(1);
    render()
  }),
  export: () => exportMenu("audio"),
  "export-compare": () => exportMenu("compare"),
  "export-exp": () => exportMenu("exp"),
  "save-note": async () => {
    const n = getNote();
    await native("saveNote", {note:n});
    noteStore[n.sha256] = n;
    render();
    toast("이 Mac에 곡 기록을 저장했습니다.");
  },
  "save-reference": () => actions["save-note"](),
  "export-references": exportReferences,
  "download-note": () => copyJson(fileTitle(active()) + "-listening-note.json", getNote())
};
document.addEventListener("click", async e => {
  const el = e.target.closest("button");
  if (!el) return;
  const d = el.dataset;
  try {
    if (d.info) showTerm(d.info);
    else if (d.page) navigate(d.page);
    else if (d.file) {
      state.active = +d.file;
      render()
    } else if (d.tab) {
      state.tab = d.tab;
      render()
    } else if (d.action) await actions[d.action]();
    else if (d.image) await downloadPlot(d.image, d.image);
    else if (d.rate) {
      const s = $("rate-" + d.rate);
      s.dataset.rated = "true";
      el.textContent = s.value
    }
  } catch (err) {
    toast(err.message)
  }
});
document.addEventListener("change", async e => {
  const el = e.target;

  if (el.id === "file-select") {
    state.active = +el.value;
    render()
  }
  if (el.dataset.choose) {
    const id = +el.dataset.choose;
    el.checked ? state.selected.add(id) : state.selected.delete(id);
    render()
  }
  if (el.id === "key-region") {
    active().keyRegion = Number(el.value);
    render();
  }
  if (el.id === "heat-channel") {
    heatChannel = Number(el.value);
    render();
  }
  if (el.id === "normalize") {
    const norm = el.value === "normalized";
    await busy("비교 음량 기준 적용 중…", async () => {
      if (norm)
        for (const f of state.files) f.norm = await measured(f, state.cfg, true);
      state.normalized = norm;
      render();
    });
    if ($("normalize")) $("normalize").value = state.normalized ? "normalized" : "raw";
  }
  if (el.id === "axis") {
    state.axis = el.value;
    render()
  }
  if (el.id === "cmp-metric") {
    state.metric = el.value;
    render()
  }
  if (el.id === "mix") $("osc-b").hidden = !el.checked;
});
document.addEventListener("input", e => {
  const el = e.target;
  if (el.id === "seek" && active()) seekAudio(+el.value).catch(err=>toast(err.message));
  if (el.id.startsWith("rate-")) {
    el.dataset.rated = "true";
    el.nextElementSibling.textContent = el.value
  }
  if (el.id === "term-search") filterGlossary(el.value);
});
document.addEventListener("submit", e => {
  if (e.target.id === "experiment-form") {
    e.preventDefault();
    runLab()
  }
});
window.openSettings = () => { if (!working) settingsDialog(); };
window.addEventListener("unhandledrejection", e => toast(e.reason?.message || String(e.reason)));
$("close-dialog").onclick = () => $("dialog").close();
$("topsettings").innerHTML = ico("settings") + "분석 설정";
render();
busy("시연용 WAV를 분석하고 있습니다. 첫 실행은 잠시 걸립니다…", async () => {
  try { noteStore = await native("notes"); } catch (error) { toast(error.message); }
  await addDemo(0);
  render();
}).finally(() => native("ready"));
