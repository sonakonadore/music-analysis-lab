// All plots consume measured arrays. Data reduction for the heatmaps lives in the engine.
export const pitchNames = ["C", "C♯", "D", "E♭", "E", "F", "F♯", "G", "A♭", "A", "B♭", "B"];
export const bandNames = ["<60 Hz", "60–250 Hz", "0.25–2 kHz", "2–6 kHz", "≥6 kHz"];
export const colors = ["#bc552e", "#437f84", "#8173a3", "#a59646", "#437c5d", "#af6382", "#736849"];
const mono = '"SFMono-Regular", Menlo, monospace';
const heatColors = [
  [0, "#262622"],
  [.17, "#41362e"],
  [.35, "#734331"],
  [.55, "#ae5837"],
  [.75, "#e68c55"],
  [.92, "#f4c88d"],
  [1, "#f8e5b6"]
];
const cfg = {
  responsive: true,
  showTips: false,
  displaylogo: false,
  scrollZoom: false,
  displayModeBar: "hover",
  modeBarButtonsToRemove: ["select2d", "lasso2d", "autoScale2d", "toImage"],
  toImageButtonOptions: {
    format: "png",
    scale: 2
  }
};
export const line = (x, y, name, color = colors[0], extra = {}) => ({
  type: "scatter",
  mode: "lines",
  x,
  y,
  name,
  line: {
    color,
    width: 1.5
  },
  ...extra
});
export const dbs = a => a.map(v => v > 0 ? 20 * Math.log10(v) : null);
export function plot(id, traces, xTitle, yTitle, extra = {}) {
  const el = document.getElementById(id);
  if (!el) return;
  const axis = {
    gridcolor: "#e2e3d8",
    zeroline: false,
    automargin: true,
    tickfont: {
      family: mono,
      size: 10,
      color: "#677062"
    },
    title: {
      font: {
        size: 10,
        color: "#626859"
      },
      standoff: 7
    }
  };
  const layout = {
    margin: {
      l: 50,
      r: 20,
      t: 10,
      b: 43
    },
    font: {
      family: '-apple-system, sans-serif',
      size: 11,
      color: "#565d50"
    },
    paper_bgcolor: "#fcfcf7",
    plot_bgcolor: "#fcfcf7",
    hovermode: "closest",
    dragmode: "zoom",
    showlegend: traces.length > 1,
    legend: {
      orientation: "h",
      y: 1.04,
      x: 0,
      yanchor: "bottom",
      font: {
        size: 10
      }
    },
    ...extra,
    xaxis: {
      ...axis,
      title: {
        ...axis.title,
        text: xTitle
      },
      ...extra.xaxis
    },
    yaxis: {
      ...axis,
      title: {
        ...axis.title,
        text: yTitle
      },
      ...extra.yaxis
    }
  };
  return Plotly.newPlot(el, traces, layout, cfg);
}
export function drawWave(id, r) {
  const w = r.wave;
  const trace = {
    type: "scatter",
    mode: "lines",
    x: [...w.t, ...w.t.slice().reverse()],
    y: [...w.high, ...w.low.slice().reverse()],
    fill: "toself",
    fillcolor: "#f7a777",
    line: {
      color: "#f4a370",
      width: .65
    },
    hoverinfo: "skip",
    name: "Waveform"
  };
  const ax = {
    gridcolor: "#3e4439",
    zeroline: false,
    tickfont: {
      family: mono,
      size: 9,
      color: "#b5bcab"
    },
    fixedrange: false
  };
  const el = document.getElementById(id);
  if (!el) return;
  const extent = Math.max(.01, ...w.high, ...w.low.map(Math.abs)) * 1.12;
  return Plotly.newPlot(el, [trace], {
    margin: {
      l: 32,
      r: 5,
      t: 3,
      b: 19
    },
    paper_bgcolor: "#262a23",
    plot_bgcolor: "#262a23",
    showlegend: false,
    xaxis: {
      ...ax,
      range: [0, r.source.duration],
      ticksuffix: " s",
      nticks: 8
    },
    yaxis: {
      ...ax,
      range: [-extent, extent],
      nticks: 3,
      fixedrange: true
    },
    dragmode: "zoom"
  }, {
    ...cfg,
    displayModeBar: false
  });
}
export function drawHeat(id, r, mode, channel = null) {
  const h = r.heat,
    chrom = mode === "chroma",
    mel = mode === "mel";
  const z = chrom ? h.chroma : mel ? (channel?.mel_db ?? h.mel_db) : (channel?.heat_db ?? h.db);
  const hz = mel ? h.mel_hz : h.hz;
  // The logarithmic display uses actual band centers. Mel filters already have nonuniform centers.
  const offset = chrom || mel ? 0 : 1;
  const trace = {
    type: "heatmap",
    x: h.t,
    y: chrom ? pitchNames : hz.slice(offset),
    z: z.slice(offset),
    colorscale: heatColors,
    zmin: chrom ? 0 : mel ? -105 : -85,
    zmax: chrom ? 1 : mel ? -25 : -15,
    colorbar: {
      thickness: 7,
      len: .88,
      outlinewidth: 0,
      tickfont: {
        size: 9
      },
      title: {
        text: chrom ? "rel." : "dB",
        side: "top",
        font: {
          size: 9
        }
      }
    },
    hovertemplate: chrom ? "%{x:.2f} s · %{y}<br>%{z:.2f}<extra></extra>" :
      "%{x:.2f} s · %{y:.0f} Hz<br>%{z:.1f} dB<extra></extra>"
  };
  return plot(id, [trace], "Time (s)", chrom ? "Pitch class" : "Frequency (Hz)", chrom ? {} : {
    yaxis: {
      type: "log",
      tickvals: [50, 100, 250, 500, 1000, 2000, 5000, 10000],
      ticktext: ["50", "100", "250", "500", "1k", "2k", "5k", "10k"]
    }
  });
}
export function spectrum(id, results) {
  const peaks = [];
  const traces = results.flatMap((r, i) => r.channel_results.map((c, j) => {
    const peak = Math.max(...c.amplitude);
    if (peak > 0) peaks.push(20 * Math.log10(peak));
    const color = colors[(results.length === 1 ? j : i) % colors.length];
    const name = results.length === 1 ? c.label : r.name + " · " + c.label;
    return line(r.spectrum.hz.slice(1), dbs(c.amplitude.slice(1)), name, color,
      {line: {color, dash: j % 2 ? "dash" : "solid"}});
  }));
  const ticks = [20, 50, 100, 250, 500, 1000, 2000, 5000, 10000, 20000];
  return plot(id, traces, "Frequency (Hz)", "Magnitude (dB re 1 FS)", {
    xaxis: {
      type: "log",
      tickmode: "array",
      tickvals: ticks,
      ticktext: ticks.map(v => v >= 1000 ? v / 1000 + "k" : String(v))
    },
    yaxis: {
      range: [Math.min(-110, ...peaks.map(v => v - 55)), Math.max(2, ...peaks.map(v => v + 3))]
    }
  });
}
export function bars(id, results, mode) {
  const pitches = mode === "pitch";
  return plot(id, results.map((r, i) => ({
    type: "bar",
    x: pitches ? pitchNames : bandNames,
    y: pitches ? r.pitch.map(v => 100 * v) : r.bands,
    name: r.name,
    marker: {
      color: colors[i % colors.length]
    }
  })), pitches ? "Pitch class" : "Frequency band", "Share (%)", {
    barmode: "group"
  });
}
export async function downloadPlot(id, name) {
  const uri = await Plotly.toImage(document.getElementById(id), {format:"png", width:1200, height:440, scale:1.5});
  await native("save", {name:name + ".png", base64:uri.split(",")[1]});
}
