(() => {
  'use strict';

  // ==========================================
  // AFTERGLOW — TONE.JS ENGINE
  // ==========================================

  if (window.afterglow) return;

  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

  const synthPanels = [];

  let audioStarted = false;
  let transportStarted = false;
  let master;
  let limiter;
  let activeSoloPanel = null;
  let randomizeDrumPattern = null;

  const melodyNotes = [
    69, 72, 76, 72, 69, 64, 67, 64, 69, 72, 77, 72, 69, 65, 64, 65, 67, 72, 76,
    79, 76, 72, 67, 64, 67, 71, 74, 71, 69, 67, 62, 67,
  ];

  const bassNotes = [
    45, 45, 52, 45, 41, 41, 48, 41, 48, 48, 43, 48, 43, 43, 50, 43,
  ];

  function getText(panel, selector) {
    return (
      panel.querySelector(selector)?.textContent.trim().toUpperCase() || ''
    );
  }

  // ==========================================
  // СОЗДАНИЕ СИНТЕЗАТОРОВ
  // ==========================================

  function makePanel(panel, index) {
    const isA = index === 0;

    const waveButtons = [
      ...panel.querySelectorAll('.wave .button, .wave .button2'),
    ];

    const runners = [...panel.querySelectorAll('.runner')];
    const pitchButtons = [...panel.querySelectorAll('.pitch .buttonlittle')];

    const settings = {
      waveform: 'sawtooth',
      detune: 0,
      attack: 0.01,
      release: 0.3,
      volume: 0.72,
      pitch: 0,
      pitchSelected: false,
      muted: false,
      solo: false,
      pan: isA ? -0.28 : 0.28,
    };

    const synth = new Tone.PolySynth(Tone.Synth, {
      oscillator: {
        type: settings.waveform,
      },
      envelope: {
        attack: settings.attack,
        decay: 0.08,
        sustain: 0.72,
        release: settings.release,
      },
      volume: -8,
    });

    synth.maxPolyphony = 8;

    const filter = new Tone.Filter({
      frequency: 8000,
      type: 'lowpass',
      rolloff: -12,
    });

    const vibrato = new Tone.Vibrato({
      frequency: 2,
      depth: 0,
      wet: 1,
    });

    const chorus = new Tone.Chorus({
      frequency: 0.8,
      delayTime: 3.5,
      depth: 0.25,
      wet: 0.16,
    }).start();

    const delay = new Tone.FeedbackDelay({
      delayTime: '8n.',
      feedback: 0.24,
      wet: 0.14,
    });

    const reverb = new Tone.Reverb({
      decay: 2.2,
      preDelay: 0.01,
      wet: 0.12,
    });

    const panner = new Tone.Panner(settings.pan);
    const channelGain = new Tone.Gain(settings.volume);
    const lfoGain = new Tone.Gain(1);

    const lfo = new Tone.LFO({
      frequency: 2,
      type: 'sine',
      min: 0,
      max: 1,
    });

    const analyser = new Tone.Analyser('waveform', 128);
    lfoGain.connect(analyser);

    synth.chain(
      filter,
      vibrato,
      chorus,
      delay,
      reverb,
      panner,
      channelGain,
      lfoGain,
      master,
    );

    const panelData = {
      panel,
      index,
      settings,
      synth,
      filter,
      vibrato,
      chorus,
      delay,
      reverb,
      panner,
      channelGain,
      lfoGain,
      lfo,
      analyser,
      basePan: settings.pan,
      notes: null,
      waveButtons,
      runners,
      pitchButtons,
      sequence: null,
      setControlValue: {},
      isA,
    };

    synthPanels.push(panelData);

    // ==========================================
    // WAVEFORM
    // ==========================================

    waveButtons.forEach((button) => {
      button.setAttribute('role', 'button');
      button.setAttribute('tabindex', '0');
      button.setAttribute('aria-pressed', 'false');

      const label = getText(button, 'p');

      const type = {
        SINE: 'sine',
        TRIANGLE: 'triangle',
        SAWTOOTH: 'sawtooth',
        SQUARE: 'square',
      }[label];

      if (!type) return;

      const selectWave = () => {
        settings.waveform = type;

        waveButtons.forEach((item) => {
          const active = item === button;
          item.classList.toggle('active', active);
          item.setAttribute('aria-pressed', String(active));
        });

        synth.set({
          oscillator: { type },
        });

        if (!settings.pitchSelected) {
          settings.pitch = 0;
          settings.pitchSelected = true;

          pitchButtons.forEach((item) => {
            const active = getText(item, 'p') === '0';
            item.classList.toggle('active', active);
            item.setAttribute('aria-pressed', String(active));
          });
        }
      };

      button.addEventListener('click', async () => {
        await ensureAudio();
        selectWave();
      });

      button.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          button.click();
        }
      });
    });

    waveButtons.forEach((button) => {
      button.classList.remove('active');
      button.setAttribute('aria-pressed', 'false');
    });

    pitchButtons.forEach((button) => {
      button.classList.remove('active');
      button.setAttribute('aria-pressed', 'false');
    });

    // ==========================================
    // RUNNERS — ПОЛЗУНКИ
    // ==========================================

    runners.forEach((runner) => {
      const label = getText(runner, '.big');

      const track = runner.querySelector('.runback');
      const handle = runner.querySelector('.square');
      const line = runner.querySelector('.line');

      if (!track || !handle) return;

      const ranges = {
        DETUNE: {
          key: 'detune',
          min: -50,
          max: 50,
          initial: settings.detune,
          format: (v) => `${Math.round(v)} ct`,
        },

        ATTACK: {
          key: 'attack',
          min: 0.005,
          max: 2,
          initial: settings.attack,
          format: (v) => `${v.toFixed(2)} s`,
        },

        RELEASE: {
          key: 'release',
          min: 0.05,
          max: 4,
          initial: settings.release,
          format: (v) => `${v.toFixed(2)} s`,
        },

        VOLUME: {
          key: 'volume',
          min: 0,
          max: 1,
          initial: settings.volume,
          format: (v) => `${Math.round(v * 100)}%`,
        },
      };

      const range = ranges[label];
      if (!range) return;

      handle.setAttribute('role', 'slider');
      handle.setAttribute('tabindex', '0');
      handle.setAttribute('aria-label', label);
      handle.setAttribute('aria-valuemin', String(range.min));
      handle.setAttribute('aria-valuemax', String(range.max));
      handle.style.touchAction = 'none';

      if (line) line.style.pointerEvents = 'none';

      function setValue(value) {
        const v = clamp(value, range.min, range.max);
        settings[range.key] = v;

        const fraction = (v - range.min) / (range.max - range.min);
        const maxTravel = Math.max(0, track.clientWidth - handle.offsetWidth);

        handle.style.position = 'absolute';
        handle.style.left = `${fraction * maxTravel}px`;
        handle.style.top = '50%';
        handle.style.transform = 'translateY(-50%)';

        handle.setAttribute('aria-valuenow', String(v));
        handle.setAttribute('aria-valuetext', range.format(v));

        let output = runner.querySelector('output');

        if (!output) {
          output = document.createElement('output');
          output.className = 'control-value';
          runner.querySelector('.big')?.appendChild(output);
        }

        output.textContent = `  ${range.format(v)}`;

        if (range.key === 'detune') {
          synth.set({ detune: v });
        }

        if (range.key === 'attack') {
          synth.set({ envelope: { attack: v } });
        }

        if (range.key === 'release') {
          synth.set({ envelope: { release: v } });
        }

        if (range.key === 'volume') {
          updateAudibility();
        }
      }

      panelData.setControlValue[range.key] = setValue;

      let dragging = false;

      const updateFromPointer = (event) => {
        const rect = track.getBoundingClientRect();
        const handleWidth = handle.offsetWidth;
        const usableWidth = Math.max(1, rect.width - handleWidth);

        const fraction = clamp(
          (event.clientX - rect.left - handleWidth / 2) / usableWidth,
          0,
          1,
        );

        setValue(range.min + fraction * (range.max - range.min));
      };

      handle.addEventListener('pointerdown', async (event) => {
        event.preventDefault();
        await ensureAudio();

        dragging = true;
        handle.setPointerCapture(event.pointerId);
        updateFromPointer(event);
      });

      handle.addEventListener('pointermove', (event) => {
        if (dragging) updateFromPointer(event);
      });

      const stopDrag = () => {
        dragging = false;
      };

      handle.addEventListener('pointerup', stopDrag);
      handle.addEventListener('pointercancel', stopDrag);

      track.addEventListener('pointerdown', async (event) => {
        if (event.target === handle) return;
        await ensureAudio();
        updateFromPointer(event);
      });

      handle.addEventListener('keydown', async (event) => {
        const supportedKeys = [
          'ArrowLeft',
          'ArrowDown',
          'ArrowRight',
          'ArrowUp',
          'Home',
          'End',
        ];

        if (!supportedKeys.includes(event.key)) return;

        event.preventDefault();
        await ensureAudio();

        const step = (range.max - range.min) / 100;
        let value = settings[range.key];

        if (event.key === 'ArrowLeft' || event.key === 'ArrowDown')
          value -= step;
        if (event.key === 'ArrowRight' || event.key === 'ArrowUp')
          value += step;
        if (event.key === 'Home') value = range.min;
        if (event.key === 'End') value = range.max;

        setValue(value);
      });

      requestAnimationFrame(() => setValue(range.initial));
    });

    // ==========================================
    // PITCH
    // ==========================================

    pitchButtons.forEach((button) => {
      const label = getText(button, 'p');
      const pitch = Number(label);

      button.setAttribute('role', 'button');
      button.setAttribute('tabindex', '0');
      button.setAttribute('aria-pressed', 'false');

      const selectPitch = async () => {
        await ensureAudio();

        settings.pitch = Number.isFinite(pitch) ? pitch : 0;
        settings.pitchSelected = true;

        pitchButtons.forEach((item) => {
          const active = item === button;
          item.classList.toggle('active', active);
          item.setAttribute('aria-pressed', String(active));
        });
      };

      button.addEventListener('click', selectPitch);
      button._afterglowSelectPitch = selectPitch;

      button.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          button.click();
        }
      });
    });

    // ==========================================
    // MUTE И SOLO
    // ==========================================

    panel.querySelectorAll('.pitch .buttonbig').forEach((button) => {
      const label = getText(button, 'p');

      button.setAttribute('role', 'button');
      button.setAttribute('tabindex', '0');
      button.setAttribute('aria-pressed', 'false');

      button.addEventListener('click', async () => {
        await ensureAudio();

        if (label === 'MUTE') {
          settings.muted = !settings.muted;
          button.classList.toggle('active', settings.muted);
          button.setAttribute('aria-pressed', String(settings.muted));
        } else if (label === 'SOLO') {
          settings.solo = !settings.solo;

          if (settings.solo) {
            activeSoloPanel = panelData;
          } else if (activeSoloPanel === panelData) {
            activeSoloPanel = null;
          }

          button.classList.toggle('active', settings.solo);
          button.setAttribute('aria-pressed', String(settings.solo));
        }

        updateAudibility();
      });

      button.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          button.click();
        }
      });
    });

    return panelData;
  }

  // ==========================================
  // ГРОМКОСТЬ И SOLO
  // ==========================================

  function updateAudibility() {
    synthPanels.forEach((data) => {
      const audibleBySolo = !activeSoloPanel || activeSoloPanel === data;
      const target =
        data.settings.muted || !audibleBySolo ? 0 : data.settings.volume;

      data.channelGain.gain.rampTo(target, 0.03);
    });
  }

  // ==========================================
  // МУЗЫКАЛЬНЫЕ ПОСЛЕДОВАТЕЛЬНОСТИ
  // ==========================================

  function createSequences() {
    synthPanels.forEach((data) => {
      const notes = [...(data.isA ? melodyNotes : bassNotes)];
      data.notes = notes;

      const subdivision = data.isA ? '8n' : '4n';
      const velocity = data.isA ? 0.16 : 0.22;

      data.sequence = new Tone.Sequence(
        (time, midiNote) => {
          if (
            data.settings.muted ||
            (activeSoloPanel && activeSoloPanel !== data)
          )
            return;

          const transposedMidi = midiNote + data.settings.pitch * 12;
          const noteName = Tone.Frequency(transposedMidi, 'midi').toNote();

          data.synth.triggerAttackRelease(
            noteName,
            data.isA ? '8n' : '8n.',
            time,
            velocity,
          );
        },
        notes,
        subdivision,
      );

      data.sequence.loop = true;
      data.sequence.start(0);
    });
  }

  // ==========================================
  // ЗАПУСК АУДИО
  // ==========================================

  async function ensureAudio() {
    if (!audioStarted) {
      await Tone.start();

      Tone.Transport.bpm.value = 108;
      Tone.Transport.start();

      transportStarted = true;
      audioStarted = true;

      document.dispatchEvent(new CustomEvent('afterglow:ready'));
    } else if (Tone.context.state !== 'running') {
      await Tone.start();
    }
  }

  // ==========================================
  // ПУБЛИЧНОЕ УПРАВЛЕНИЕ
  // ==========================================

  window.afterglow = {
    start: ensureAudio,

    getMaster: () => master,

    play: async () => {
      await ensureAudio();

      if (!transportStarted) {
        Tone.Transport.start();
        transportStarted = true;
      }
    },

    stop: () => {
      if (audioStarted) {
        Tone.Transport.stop();
        transportStarted = false;

        synthPanels.forEach(({ synth }) => synth.releaseAll());

        document.dispatchEvent(new CustomEvent('afterglow:stop'));
      }
    },

    setBpm: (bpm) => {
      if (window.Tone) {
        Tone.Transport.bpm.rampTo(clamp(Number(bpm), 60, 180), 0.05);
      }
    },

    getState: () => synthPanels.map(({ settings }) => ({ ...settings })),
  };

  // ==========================================
  // ИНИЦИАЛИЗАЦИЯ СИНТЕЗАТОРОВ
  // ==========================================

  function initSynths() {
    const panels = [...document.querySelectorAll('.synth')];

    if (panels.length < 2) {
      console.warn('AFTERGLOW: expected two .synth elements.');
      return;
    }

    master = new Tone.Gain(0.7);
    limiter = new Tone.Limiter(-1);

    master.connect(limiter);
    limiter.toDestination();

    panels.forEach((panel, index) => makePanel(panel, index));

    createSequences();
  }

  // ==========================================
  // DRUM MACHINE — 8 × 8
  // ==========================================

  function initDrumMachine() {
    const drumsContainer = document.querySelector('.drums');

    if (!drumsContainer) {
      console.warn('Drum Machine: контейнер .drums не найден.');
      return;
    }

    if (!master) {
      console.error('Drum Machine: общий аудиоканал не создан.');
      return;
    }

    const allRows = [...drumsContainer.querySelectorAll('.drumrow')];

    const drumRows = allRows.filter((row) => {
      return row.querySelectorAll('.buttonlittle').length === 8;
    });

    if (drumRows.length !== 8) {
      console.error('Drum Machine: необходимо 8 рядов по 8 кнопок.');
      return;
    }

    const buttons = drumRows.map((row) => [
      ...row.querySelectorAll('.buttonlittle'),
    ]);

    const playButton = document.querySelector('#drumPlay');
    const clearButton = document.querySelector('#drumClear');

    if (!playButton || !clearButton) {
      console.error('Drum Machine: проверь id drumPlay и drumClear.');
      return;
    }

    const pattern = Array.from({ length: 8 }, () => Array(8).fill(false));

    const kick = new Tone.MembraneSynth({
      pitchDecay: 0.05,
      octaves: 6,
      oscillator: { type: 'sine' },
      envelope: { attack: 0.001, decay: 0.35, sustain: 0 },
    });

    const snare = new Tone.NoiseSynth({
      noise: { type: 'white' },
      envelope: { attack: 0.001, decay: 0.18, sustain: 0 },
    });

    const hihat = new Tone.MetalSynth({
      frequency: 250,
      envelope: { attack: 0.001, decay: 0.07, release: 0.01 },
      harmonicity: 5.1,
      modulationIndex: 32,
      resonance: 4000,
      octaves: 1.5,
    });

    const clap = new Tone.NoiseSynth({
      noise: { type: 'white' },
      envelope: { attack: 0.001, decay: 0.12, sustain: 0 },
    });

    kick.connect(master);
    snare.connect(master);
    hihat.connect(master);
    clap.connect(master);

    function playDrum(row, time) {
      const instrument = Math.floor(row / 2);

      switch (instrument) {
        case 0:
          kick.triggerAttackRelease('C1', '8n', time);
          break;
        case 1:
          snare.triggerAttackRelease('16n', time);
          break;
        case 2:
          hihat.triggerAttackRelease('32n', time);
          break;
        case 3:
          clap.triggerAttackRelease('16n', time);
          break;
      }
    }

    buttons.forEach((row, rowIndex) => {
      row.forEach((button, stepIndex) => {
        button.setAttribute('role', 'button');
        button.setAttribute('tabindex', '0');
        button.setAttribute('aria-pressed', 'false');

        function toggleStep() {
          pattern[rowIndex][stepIndex] = !pattern[rowIndex][stepIndex];

          button.classList.toggle('active', pattern[rowIndex][stepIndex]);
          button.setAttribute(
            'aria-pressed',
            String(pattern[rowIndex][stepIndex]),
          );
        }

        button.addEventListener('click', toggleStep);

        button.addEventListener('keydown', (event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            toggleStep();
          }
        });
      });
    });

    const steps = Array.from({ length: 8 }, (_, index) => index);

    const drumSequence = new Tone.Sequence(
      (time, step) => {
        for (let row = 0; row < 8; row++) {
          if (pattern[row][step]) playDrum(row, time);
        }
      },
      steps,
      '16n',
    );

    drumSequence.start(0);

    let isPlaying = false;
    const playLabel = playButton.querySelector('p');

    playButton.setAttribute('role', 'button');
    playButton.setAttribute('tabindex', '0');

    async function togglePlayback() {
      try {
        if (!isPlaying) {
          await window.afterglow.play();

          isPlaying = true;
          playButton.classList.add('active');

          if (playLabel) playLabel.textContent = 'STOP';
        } else {
          window.afterglow.stop();

          isPlaying = false;
          playButton.classList.remove('active');

          if (playLabel) playLabel.textContent = 'PLAY';
        }
      } catch (error) {
        console.error('Drum Machine: ошибка воспроизведения.', error);
      }
    }

    playButton.addEventListener('click', togglePlayback);

    playButton.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        togglePlayback();
      }
    });

    document.addEventListener('afterglow:stop', () => {
      isPlaying = false;
      playButton.classList.remove('active');
      if (playLabel) playLabel.textContent = 'PLAY';
    });

    clearButton.setAttribute('role', 'button');
    clearButton.setAttribute('tabindex', '0');

    function clearPattern() {
      for (let row = 0; row < 8; row++) {
        for (let step = 0; step < 8; step++) {
          pattern[row][step] = false;
          buttons[row][step].classList.remove('active');
          buttons[row][step].setAttribute('aria-pressed', 'false');
        }
      }
    }

    randomizeDrumPattern = function () {
      const probabilities = [0.38, 0.16, 0.1, 0.24, 0.62, 0.34, 0.08, 0.18];

      for (let row = 0; row < 8; row++) {
        for (let step = 0; step < 8; step++) {
          let probability = probabilities[row];

          if ((row === 0 || row === 1) && step === 0) {
            probability = 0.98;
          }

          if ((row === 2 || row === 3) && (step === 2 || step === 6)) {
            probability = Math.max(probability, 0.72);
          }

          if ((row === 4 || row === 5) && step % 2 === 0) {
            probability = Math.min(0.9, probability + 0.16);
          }

          const active = Math.random() < probability;

          pattern[row][step] = active;
          buttons[row][step].classList.toggle('active', active);
          buttons[row][step].setAttribute('aria-pressed', String(active));
        }
      }
    };

    clearButton.addEventListener('click', clearPattern);

    clearButton.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        clearPattern();
      }
    });

    console.log('AFTERGLOW: Drum Machine 8 × 8 загружена.');
  }

  // ==========================================
  // LFO + RANDOMIZER
  // ==========================================

  function initModulationAndRandomizer() {
    const lfoPanel = document.querySelector('.six .lfo1');
    const randomizerPanel = document.querySelector('.six .randomizer1');

    if (!lfoPanel && !randomizerPanel) return;

    const chooseButtons = lfoPanel
      ? [...lfoPanel.querySelectorAll('.choose .button, .choose .button2')]
      : [];

    let selectedLfoPanel = synthPanels[0] || null;
    let selectedTarget = 'VOLUME';
    let selectedWave = 'sine';
    let lfoEnabled = false;
    let lfoRate = 2;
    let lfoDepth = 0.35;

    const lfoControlSetters = {};

    function setActive(buttons, selected) {
      buttons.forEach((button) => {
        const active = button === selected;
        button.classList.toggle('active', active);
        button.setAttribute('aria-pressed', String(active));
      });
    }

    function bindButton(button, callback) {
      button.setAttribute('role', 'button');
      button.setAttribute('tabindex', '0');
      button.setAttribute('aria-pressed', 'false');

      button.addEventListener('click', callback);

      button.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          button.click();
        }
      });
    }

    function disconnectLfo(data) {
      if (!data) return;

      try {
        data.lfo.disconnect();
      } catch (error) {
        // LFO может быть ещё не подключён.
      }
    }

    function updateLfoRange(data) {
      if (!data) return;

      const depth = clamp(lfoDepth, 0, 1);
      const basePan = data.basePan;

      if (selectedTarget === 'VOLUME') {
        data.lfo.min = 1 - depth * 0.85;
        data.lfo.max = 1;
      } else if (selectedTarget === 'PAN') {
        data.lfo.min = clamp(basePan - depth * 0.72, -1, 1);
        data.lfo.max = clamp(basePan + depth * 0.72, -1, 1);
      } else if (selectedTarget === 'FILTER') {
        data.lfo.min = Math.max(200, 8000 - depth * 7800);
        data.lfo.max = Math.min(18000, 8000 + depth * 10000);
      } else if (selectedTarget === 'PITCH') {
        data.lfo.min = -depth * 50;
        data.lfo.max = depth * 50;
      }
    }

    function connectLfoTarget() {
      if (!selectedLfoPanel) return;

      synthPanels.forEach((data) => {
        disconnectLfo(data);
        data.lfo.stop();
        data.vibrato.depth = 0;
      });

      const data = selectedLfoPanel;

      data.lfo.type = selectedWave;
      data.lfo.frequency.rampTo(lfoRate, 0.05);

      updateLfoRange(data);

      if (selectedTarget === 'PITCH') {
        const detuneTarget = data.synth.detune;

        if (detuneTarget && typeof detuneTarget.connect === 'function') {
          data.lfo.connect(detuneTarget);
          data.vibrato.depth = 0;
        } else {
          data.vibrato.frequency.rampTo(lfoRate, 0.05);
          data.vibrato.depth = clamp(lfoDepth * 0.5, 0, 0.5);
          if ('type' in data.vibrato) data.vibrato.type = selectedWave;
        }
      } else if (selectedTarget === 'VOLUME') {
        data.lfo.connect(data.lfoGain.gain);
      } else if (selectedTarget === 'FILTER') {
        data.lfo.connect(data.filter.frequency);
      } else if (selectedTarget === 'PAN') {
        data.lfo.connect(data.panner.pan);
      }

      if (lfoEnabled) {
        data.lfo.start();
      } else {
        data.lfo.stop();
      }
    }

    if (lfoPanel) {
      chooseButtons.forEach((button) => {
        bindButton(button, async () => {
          await ensureAudio();

          const label = getText(button, 'p');
          const index = label.includes('02') ? 1 : 0;

          selectedLfoPanel = synthPanels[index] || synthPanels[0];

          setActive(chooseButtons, button);
          connectLfoTarget();
        });
      });

      const lfoWaveButtons = [
        ...lfoPanel.querySelectorAll('.wave .button, .wave .button2'),
      ];

      const waveMap = {
        SINE: 'sine',
        TRIANGLE: 'triangle',
        SAWTOOTH: 'sawtooth',
        SQUARE: 'square',
      };

      lfoWaveButtons.forEach((button) => {
        bindButton(button, async () => {
          await ensureAudio();

          const type = waveMap[getText(button, 'p')];
          if (!type) return;

          selectedWave = type;
          setActive(lfoWaveButtons, button);
          connectLfoTarget();
        });
      });

      const targetButtons = [
        ...lfoPanel.querySelectorAll('.target .button, .target .button2'),
      ];

      targetButtons.forEach((button) => {
        bindButton(button, async () => {
          await ensureAudio();

          const target = getText(button, 'p');

          if (!['VOLUME', 'PITCH', 'FILTER', 'PAN'].includes(target)) return;

          selectedTarget = target;
          setActive(targetButtons, button);
          connectLfoTarget();
        });
      });

      const lfoRunners = [...lfoPanel.querySelectorAll('.runner')];

      const lfoRanges = [
        { key: 'rate', min: 0.1, max: 12, initial: lfoRate },
        { key: 'depth', min: 0, max: 1, initial: lfoDepth },
      ];

      lfoRunners.forEach((runner, index) => {
        const range = lfoRanges[index];
        if (!range) return;

        const track = runner.querySelector('.runback');
        const handle = runner.querySelector('.square');

        if (!track || !handle) return;

        handle.setAttribute('role', 'slider');
        handle.setAttribute('tabindex', '0');
        handle.setAttribute('aria-label', range.key.toUpperCase());
        handle.setAttribute('aria-valuemin', String(range.min));
        handle.setAttribute('aria-valuemax', String(range.max));
        handle.style.touchAction = 'none';

        function setValue(value) {
          const next = clamp(value, range.min, range.max);

          if (range.key === 'rate') {
            lfoRate = next;
          } else {
            lfoDepth = next;
          }

          const fraction = (next - range.min) / (range.max - range.min);
          const maxTravel = Math.max(0, track.clientWidth - handle.offsetWidth);

          handle.style.position = 'absolute';
          handle.style.left = `${fraction * maxTravel}px`;
          handle.style.top = '50%';
          handle.style.transform = 'translateY(-50%)';

          handle.setAttribute('aria-valuenow', String(next));

          if (selectedLfoPanel) {
            selectedLfoPanel.lfo.frequency.rampTo(lfoRate, 0.05);
            selectedLfoPanel.vibrato.frequency.rampTo(lfoRate, 0.05);

            if (selectedTarget === 'PITCH') {
              selectedLfoPanel.vibrato.depth = clamp(lfoDepth * 0.5, 0, 0.5);
            }

            updateLfoRange(selectedLfoPanel);

            if (lfoEnabled) connectLfoTarget();
          }
        }

        lfoControlSetters[range.key] = setValue;

        let dragging = false;

        const updateFromPointer = (event) => {
          const rect = track.getBoundingClientRect();
          const usableWidth = Math.max(1, rect.width - handle.offsetWidth);

          const fraction = clamp(
            (event.clientX - rect.left - handle.offsetWidth / 2) / usableWidth,
            0,
            1,
          );

          setValue(range.min + fraction * (range.max - range.min));
        };

        handle.addEventListener('pointerdown', async (event) => {
          event.preventDefault();
          await ensureAudio();

          dragging = true;
          handle.setPointerCapture(event.pointerId);
          updateFromPointer(event);
        });

        handle.addEventListener('pointermove', (event) => {
          if (dragging) updateFromPointer(event);
        });

        const stopDrag = () => {
          dragging = false;
        };

        handle.addEventListener('pointerup', stopDrag);
        handle.addEventListener('pointercancel', stopDrag);

        track.addEventListener('pointerdown', async (event) => {
          if (event.target === handle) return;
          await ensureAudio();
          updateFromPointer(event);
        });

        handle.addEventListener('keydown', async (event) => {
          const keys = [
            'ArrowLeft',
            'ArrowDown',
            'ArrowRight',
            'ArrowUp',
            'Home',
            'End',
          ];

          if (!keys.includes(event.key)) return;

          event.preventDefault();
          await ensureAudio();

          const step = (range.max - range.min) / 100;
          let value = range.key === 'rate' ? lfoRate : lfoDepth;

          if (event.key === 'ArrowLeft' || event.key === 'ArrowDown')
            value -= step;
          if (event.key === 'ArrowRight' || event.key === 'ArrowUp')
            value += step;
          if (event.key === 'Home') value = range.min;
          if (event.key === 'End') value = range.max;

          setValue(value);
        });

        requestAnimationFrame(() => setValue(range.initial));
      });

      const onOffButtons = [...lfoPanel.querySelectorAll('.onoff .buttonbig')];

      onOffButtons.forEach((button) => {
        bindButton(button, async () => {
          await ensureAudio();

          const label = getText(button, 'p');
          lfoEnabled = label === 'ON';

          onOffButtons.forEach((item) => {
            const active = getText(item, 'p') === (lfoEnabled ? 'ON' : 'OFF');
            item.classList.toggle('active', active);
            item.setAttribute('aria-pressed', String(active));
          });

          connectLfoTarget();
        });
      });
    }

    // ==========================================
    // RANDOMIZER
    // ==========================================

    if (randomizerPanel) {
      const modeButtons = [
        ...randomizerPanel.querySelectorAll(
          '.random .buttons .button, .random .buttons .button2',
        ),
      ];

      const randomButton = randomizerPanel.querySelector(
        '.random > .buttonbig',
      );
      const lockRows = [...randomizerPanel.querySelectorAll('.lock')];

      const lockButtons = lockRows.map((row) =>
        row.querySelector('.buttonbig'),
      );

      let randomMode = 'ALL';
      const locked = [false, false];

      const random = (min, max) => min + Math.random() * (max - min);
      const pick = (items) => items[Math.floor(Math.random() * items.length)];

      function updateWaveHighlight(data) {
        data.waveButtons.forEach((button) => {
          const active =
            getText(button, 'p') === data.settings.waveform.toUpperCase();
          button.classList.toggle('active', active);
          button.setAttribute('aria-pressed', String(active));
        });
      }

      function randomizeMelody(data) {
        const pool = data.isA ? melodyNotes : bassNotes;
        const low = data.isA ? 60 : 36;
        const high = data.isA ? 81 : 52;

        data.notes = data.notes.map(() => {
          const candidate = pick(pool);
          return clamp(Math.round(candidate + random(-2, 2)), low, high);
        });

        if (data.sequence) {
          const sequenceEvents = data.sequence.events;

          if (Array.isArray(sequenceEvents)) {
            data.notes.forEach((note, index) => {
              if (index < sequenceEvents.length) {
                sequenceEvents[index] = note;
              }
            });
          } else {
            console.warn(
              'AFTERGLOW: не удалось получить массив событий Tone.Sequence.',
            );
          }
        }
      }

      function randomizeSound(data) {
        const waveforms = ['sine', 'triangle', 'sawtooth', 'square'];

        data.settings.waveform = pick(waveforms);
        data.settings.detune = Math.round(random(-35, 35));
        data.settings.attack = Number(random(0.005, 0.65).toFixed(3));
        data.settings.release = Number(random(0.12, 2.2).toFixed(2));
        data.settings.volume = Number(random(0.35, 0.95).toFixed(2));
        data.settings.pitch = pick([-2, -1, 0, 1]);
        data.settings.pitchSelected = true;

        data.synth.set({
          oscillator: { type: data.settings.waveform },
          detune: data.settings.detune,
          envelope: {
            attack: data.settings.attack,
            release: data.settings.release,
          },
        });

        if (data.setControlValue.detune)
          data.setControlValue.detune(data.settings.detune);
        if (data.setControlValue.attack)
          data.setControlValue.attack(data.settings.attack);
        if (data.setControlValue.release)
          data.setControlValue.release(data.settings.release);
        if (data.setControlValue.volume)
          data.setControlValue.volume(data.settings.volume);

        data.pitchButtons.forEach((button) => {
          const active = Number(getText(button, 'p')) === data.settings.pitch;
          button.classList.toggle('active', active);
          button.setAttribute('aria-pressed', String(active));
        });

        updateWaveHighlight(data);
        updateAudibility();
      }

      function randomizeFx(data) {
        data.chorus.frequency.rampTo(random(0.2, 2.5), 0.08);
        data.chorus.depth = random(0.1, 0.8);
        data.chorus.wet.rampTo(random(0.05, 0.4), 0.08);

        data.delay.feedback.rampTo(random(0.12, 0.48), 0.08);
        data.delay.wet.rampTo(random(0.04, 0.3), 0.08);

        data.reverb.decay = random(1.2, 4.5);
        data.reverb.wet.rampTo(random(0.05, 0.28), 0.08);
      }

      function randomizeLfo() {
        if (!lfoPanel) return;

        const waveButtons = [
          ...lfoPanel.querySelectorAll('.wave .button, .wave .button2'),
        ];

        const targetButtons = [
          ...lfoPanel.querySelectorAll('.target .button, .target .button2'),
        ];

        const waveMap = {
          SINE: 'sine',
          TRIANGLE: 'triangle',
          SAWTOOTH: 'sawtooth',
          SQUARE: 'square',
        };

        const waveButton = pick(waveButtons);
        const targetButton = pick(targetButtons);

        if (waveButton) {
          selectedWave = waveMap[getText(waveButton, 'p')] || 'sine';
          setActive(waveButtons, waveButton);
        }

        if (targetButton) {
          selectedTarget = getText(targetButton, 'p');
          setActive(targetButtons, targetButton);
        }

        lfoRate = Number(random(0.3, 8).toFixed(2));
        lfoDepth = Number(random(0.2, 0.95).toFixed(2));

        if (lfoControlSetters.rate) lfoControlSetters.rate(lfoRate);
        if (lfoControlSetters.depth) lfoControlSetters.depth(lfoDepth);

        connectLfoTarget();

        const onOffButtons = [
          ...lfoPanel.querySelectorAll('.onoff .buttonbig'),
        ];

        const onButton = onOffButtons.find(
          (button) => getText(button, 'p') === 'ON',
        );
        const offButton = onOffButtons.find(
          (button) => getText(button, 'p') === 'OFF',
        );

        lfoEnabled = true;

        if (onButton) setActive(onOffButtons, onButton);
        if (offButton) offButton.setAttribute('aria-pressed', 'false');

        connectLfoTarget();
      }

      function runRandomizer() {
        const targets = synthPanels.filter((data) => !locked[data.index]);
        if (!targets.length) return;

        targets.forEach((data) => {
          if (randomMode === 'MELODY' || randomMode === 'ALL')
            randomizeMelody(data);
          if (randomMode === 'SOUND' || randomMode === 'ALL')
            randomizeSound(data);
          if (randomMode === 'FX' || randomMode === 'ALL') randomizeFx(data);
        });

        if (randomMode === 'MELODY' || randomMode === 'ALL') {
          if (typeof randomizeDrumPattern === 'function')
            randomizeDrumPattern();
        }

        if (randomMode === 'FX' || randomMode === 'ALL') randomizeLfo();
      }

      modeButtons.forEach((button) => {
        bindButton(button, () => {
          const mode = getText(button, 'p');

          if (!['MELODY', 'SOUND', 'FX', 'ALL'].includes(mode)) return;

          randomMode = mode;
          setActive(modeButtons, button);
        });
      });

      lockButtons.forEach((button, index) => {
        if (!button) return;

        bindButton(button, () => {
          locked[index] = !locked[index];

          button.classList.toggle('active', locked[index]);
          button.setAttribute('aria-pressed', String(locked[index]));
        });
      });

      if (randomButton) {
        bindButton(randomButton, async () => {
          await ensureAudio();

          randomButton.classList.add('active');
          randomButton.setAttribute('aria-pressed', 'true');

          runRandomizer();
        });
      }
    }

    console.log('AFTERGLOW: LFO и Randomizer загружены.');
  }

  // ==========================================
  // AUDIO VISUALIZER
  // ==========================================

  function initVisualizer() {
    const container = document.querySelector('#synth-visualizer');
    if (!container) return;

    const barCount = 20;
    const bars = [];

    container.innerHTML = '';

    for (let i = 0; i < barCount; i++) {
      const bar = document.createElement('div');
      bar.className = 'visualizer-bar';
      container.appendChild(bar);
      bars.push(bar);
    }

    function animate() {
      const signals = synthPanels
        .map((data) => data.analyser)
        .filter(Boolean)
        .map((analyser) => analyser.getValue());

      bars.forEach((bar, index) => {
        let amplitude = 0;

        signals.forEach((signal) => {
          const start = Math.floor((index / barCount) * signal.length);

          const end = Math.max(
            start + 1,
            Math.floor(((index + 1) / barCount) * signal.length),
          );

          let peak = 0;

          for (let i = start; i < end && i < signal.length; i++) {
            peak = Math.max(peak, Math.abs(signal[i] || 0));
          }

          amplitude = Math.max(amplitude, peak);
        });

        const height = 10 + Math.min(90, Math.pow(amplitude, 0.7) * 200);

        bar.style.height = `${height}%`;
      });

      requestAnimationFrame(animate);
    }

    animate();
  }

  // ==========================================
  // ОБЩАЯ ИНИЦИАЛИЗАЦИЯ
  // ==========================================

  function init() {
    if (!window.Tone) {
      console.error('Tone.js не найден.');
      return;
    }

    initSynths();
    initModulationAndRandomizer();
    initDrumMachine();
    initVisualizer();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, {
      once: true,
    });
  } else {
    init();
  }
})();
