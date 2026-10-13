(() => {
  'use strict';

  // AFTERGLOW — Tone.js engine
  // Tone.js должен подключаться в HTML перед этим файлом.

  if (window.afterglow) return;

  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

  const synthPanels = [];

  let audioStarted = false;
  let transportStarted = false;
  let master, limiter;
  let activeSoloPanel = null;

  // Музыкальная последовательность: 108 BPM
  // Первый синтезатор — мелодия из 32 нот.
  // Второй синтезатор — басовая партия из 16 нот.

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
      muted: false,
      solo: false,
      pan: isA ? -0.28 : 0.28,
    };

    // Основной синтезатор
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

    // Хорус
    const chorus = new Tone.Chorus({
      frequency: 0.8,
      delayTime: 3.5,
      depth: 0.25,
      wet: 0.16,
    }).start();

    // Эхо
    const delay = new Tone.FeedbackDelay({
      delayTime: '8n.',
      feedback: 0.24,
      wet: 0.14,
    });

    // Реверберация
    const reverb = new Tone.Reverb({
      decay: 2.2,
      preDelay: 0.01,
      wet: 0.12,
    });

    // Панорамирование:
    // Synth 01 — немного левее.
    // Synth 02 — немного правее.
    const panner = new Tone.Panner(settings.pan);

    // Громкость канала
    const channelGain = new Tone.Gain(settings.volume);

    // Соединение аудиоэффектов
    synth.chain(chorus, delay, reverb, panner, channelGain, master);

    const panelData = {
      panel,
      index,
      settings,
      synth,
      chorus,
      delay,
      reverb,
      panner,
      channelGain,
      waveButtons,
      runners,
      pitchButtons,
      sequence: null,
      isA,
    };

    synthPanels.push(panelData);

    // ==========================================
    // WAVEFORM — выбор формы звуковой волны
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

      const selectWave = () => {
        settings.waveform = type;

        // Подсвечиваем выбранную форму волны
        waveButtons.forEach((item) => {
          const active = item === button;

          item.classList.toggle('active', active);

          item.setAttribute('aria-pressed', String(active));
        });

        synth.set({
          oscillator: {
            type,
          },
        });

        // При первом выборе WAVEFORM активируем PITCH 0,
        // только если пользователь ещё не выбирал октаву.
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

    // Изначально ни одна waveform-кнопка не подсвечена
    waveButtons.forEach((button) => {
      button.classList.remove('active');
      button.setAttribute('aria-pressed', 'false');
    });
    // Изначально ни одна кнопка PITCH не подсвечена
    pitchButtons.forEach((button) => {
      button.classList.remove('active');
      button.setAttribute('aria-pressed', 'false');
    });
    // ==========================================
    // RUNNERS — перетаскиваемые ползунки
    // DETUNE, ATTACK, RELEASE, VOLUME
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

      if (line) {
        line.style.pointerEvents = 'none';
      }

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

        // Показываем значение рядом с названием параметра.
        let output = runner.querySelector('output');

        if (!output) {
          output = document.createElement('output');
          output.className = 'control-value';

          runner.querySelector('.big')?.appendChild(output);
        }

        output.textContent = `  ${range.format(v)}`;

        // Обновляем параметры синтезатора.
        if (range.key === 'detune') {
          synth.set({
            detune: v,
          });
        }

        if (range.key === 'attack') {
          synth.set({
            envelope: {
              attack: v,
            },
          });
        }

        if (range.key === 'release') {
          synth.set({
            envelope: {
              release: v,
            },
          });
        }

        if (range.key === 'volume') {
          updateAudibility();
        }
      }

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

      // Перетаскивание квадрата
      handle.addEventListener('pointerdown', async (event) => {
        event.preventDefault();

        await ensureAudio();

        dragging = true;

        handle.setPointerCapture(event.pointerId);

        updateFromPointer(event);
      });

      handle.addEventListener('pointermove', (event) => {
        if (dragging) {
          updateFromPointer(event);
        }
      });

      const stopDrag = () => {
        dragging = false;
      };

      handle.addEventListener('pointerup', stopDrag);
      handle.addEventListener('pointercancel', stopDrag);

      // Клик по линии перемещает квадрат к месту клика.
      track.addEventListener('pointerdown', async (event) => {
        if (event.target === handle) return;

        await ensureAudio();

        updateFromPointer(event);
      });

      // Поддержка клавиатуры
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

        if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
          value -= step;
        }

        if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
          value += step;
        }

        if (event.key === 'Home') {
          value = range.min;
        }

        if (event.key === 'End') {
          value = range.max;
        }

        setValue(value);
      });

      // Начальное положение квадрата
      requestAnimationFrame(() => {
        setValue(range.initial);
      });
    });

    // ==========================================
    // PITCH — изменение высоты мелодии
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

        pitchButtons.forEach((item) => {
          const active = item === button;

          item.classList.toggle('active', active);

          item.setAttribute('aria-pressed', String(active));
        });
      };

      button.addEventListener('click', selectPitch);

      button.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          button.click();
        }
      });
    });

    // ==========================================
    // MUTE и SOLO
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
  // Управление громкостью и SOLO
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
  // Создание музыкальных последовательностей
  // ==========================================

  function createSequences() {
    synthPanels.forEach((data) => {
      const notes = data.isA ? melodyNotes : bassNotes;

      const subdivision = data.isA ? '8n' : '4n';

      const velocity = data.isA ? 0.16 : 0.22;

      data.sequence = new Tone.Sequence(
        (time, midiNote) => {
          if (
            data.settings.muted ||
            (activeSoloPanel && activeSoloPanel !== data)
          ) {
            return;
          }

          // Каждый шаг PITCH изменяет высоту на октаву.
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
  // Запуск аудио после действия пользователя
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
  // Публичные функции
  // ==========================================

  window.afterglow = {
    start: ensureAudio,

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

        synthPanels.forEach(({ synth }) => {
          synth.releaseAll();
        });
      }
    },

    setBpm: (bpm) => {
      if (window.Tone) {
        Tone.Transport.bpm.rampTo(clamp(Number(bpm), 60, 180), 0.05);
      }
    },

    getState: () =>
      synthPanels.map(({ settings }) => ({
        ...settings,
      })),
  };

  // ==========================================
  // Инициализация
  // ==========================================

  function init() {
    const panels = [...document.querySelectorAll('.synth')];

    if (panels.length < 2) {
      console.warn('AFTERGLOW: expected two .synth elements.');
      return;
    }

    // Главный канал и ограничитель громкости
    master = new Tone.Gain(0.7);

    limiter = new Tone.Limiter(-1);

    master.connect(limiter);

    limiter.toDestination();

    // Создаём оба синтезатора
    panels.forEach((panel, index) => {
      makePanel(panel, index);
    });

    // Запускаем музыкальные последовательности.
    // Звук начнётся после первого действия пользователя.
    createSequences();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
