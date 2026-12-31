// 「じ」「ふん」2枠へのテンキー入力。純粋な状態遷移で、キーは '0'〜'9' / 'del' / 'ok'。

/** fixedMinute（Lv.1）は「ふん」が 00 固定。fresh は枠を選び直した直後で、次の数字が書き換えになる */
export const createClockInput = (fixedMinute = false) =>
  Object.freeze({ hour: '', minute: fixedMinute ? '00' : '', field: 'hour', fixedMinute, fresh: false });

const update = (state, changes) => Object.freeze({ ...state, fresh: false, ...changes });

/** 枠をタップした */
export function selectClockField(state, field) {
  if (field === 'minute' && state.fixedMinute) return state;
  return update(state, { field, fresh: true });
}

/** 「じ」が 1 だけで、2桁目か確定を待っている（OK は「つぎへ」になる） */
export const isHourPending = (state) => !state.fixedMinute && state.field === 'hour' && state.hour === '1';

function typeHour(state, digit) {
  const after = state.fixedMinute ? 'hour' : 'minute';
  if (state.hour === '1' && !state.fresh) {
    if (digit <= '2') return update(state, { hour: `1${digit}`, field: after });
    // 1じ と確定して、その数字は「ふん」の1桁目
    if (!state.fixedMinute) return update(state, { field: 'minute', minute: digit });
  }
  if (digit === '0') return state;
  return update(state, { hour: digit, field: digit === '1' ? 'hour' : after });
}

function typeMinute(state, digit) {
  const text = state.fresh ? digit : state.minute + digit;
  if (text.length > 2 || Number(text) > 59) return state;
  return update(state, { minute: text });
}

function remove(state) {
  if (state.field === 'minute' && state.minute !== '') return update(state, { minute: state.minute.slice(0, -1) });
  return update(state, { field: 'hour', hour: state.hour.slice(0, -1) });
}

/** @returns {{ state, submit: { hour: number, minute: number } | null }} */
export function pressClockKey(state, key) {
  const done = (next) => ({ state: next, submit: null });
  if (key === 'del') return done(remove(state));
  if (key === 'ok') {
    if (state.hour === '') return done(update(state, { field: 'hour' }));
    if (state.field === 'hour' && !state.fixedMinute && state.minute === '') return done(update(state, { field: 'minute' }));
    if (state.minute === '') return done(state);
    return { state, submit: { hour: Number(state.hour), minute: Number(state.minute) } };
  }
  if (!/^[0-9]$/.test(key)) return done(state);
  return done(state.field === 'hour' ? typeHour(state, key) : typeMinute(state, key));
}
