import '@fontsource/dm-sans/latin-400.css';
import '@fontsource/dm-sans/latin-500.css';
import '@fontsource/dm-sans/latin-600.css';
import '@fontsource/dm-sans/latin-700.css';
import '@fontsource/dm-serif-display/latin-400-italic.css';
import './style.css';
import {
  createIcons,
  CalendarDays,
  Palette,
  SlidersHorizontal,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ArrowUpRight,
  Earth,
  Sun,
  Plus,
  Sparkles,
  Sprout,
  X,
  SunMoon,
  Moon,
  Monitor,
  Clock3,
  BellRing,
  Bell,
  Download,
  Smartphone,
  Check,
  ArrowRight,
  CircleCheckBig,
  Coffee,
  Trash2,
} from 'lucide';
import {
  dateKey,
  parseDate,
  monthDays,
  holidaysForYear,
  isCompleteHolidayYear,
  COMPLETE_HOLIDAY_YEARS,
  isValidDateKey,
  isValidTime,
  yearProgress,
  makeICS,
  createAgendaBackup,
  parseAgendaBackup,
  upcomingEventsForDate,
} from './calendar.js';
import { authConfigured, supabase } from './account.js';

const BASE_URL = import.meta.env.BASE_URL;
const $ = (selector) => document.querySelector(selector);
const icons = {
  CalendarDays,
  Palette,
  SlidersHorizontal,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ArrowUpRight,
  Earth,
  Sun,
  Plus,
  Sparkles,
  Sprout,
  X,
  SunMoon,
  Moon,
  Monitor,
  Clock3,
  BellRing,
  Bell,
  Download,
  Smartphone,
  Check,
  ArrowRight,
  CircleCheckBig,
  Coffee,
  Trash2,
};
const refreshIcons = () => createIcons({ icons });
const icon = (name) => `<i data-lucide="${name}"></i>`;
const escapeHTML = (text) =>
  String(text).replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char],
  );
const storage = {
  read(key, fallback) {
    try {
      return JSON.parse(localStorage.getItem(key)) ?? fallback;
    } catch {
      return fallback;
    }
  },
  write(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  },
};
// crypto.randomUUID only exists in secure contexts; fall back so agenda
// creation keeps working over plain-HTTP LAN addresses while developing.
function createEventId() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `evt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
const themeDefinitions = [
  { id: 'sage', name: 'Sage Studio', description: 'Tenang, natural, seimbang.', color: '#78936a' },
  { id: 'sand', name: 'Golden Hour', description: 'Hangat seperti sore hari.', color: '#c6aa7d' },
  {
    id: 'lavender',
    name: 'Lavender Haze',
    description: 'Lembut, sedikit dreamy.',
    color: '#a695bc',
  },
  { id: 'ocean', name: 'Ocean Breeze', description: 'Segar, seluas samudra.', color: '#82a6b6' },
];
const savedSettings = storage.read('axx-settings', {});
const settings = {
  theme: themeDefinitions.some((t) => t.id === savedSettings.theme) ? savedSettings.theme : 'sage',
  mode: ['light', 'dark', 'system'].includes(savedSettings.mode) ? savedSettings.mode : 'light',
  format24: savedSettings.format24 !== false,
  timezone: ['local', 'Asia/Jakarta', 'Asia/Makassar', 'Asia/Jayapura'].includes(
    savedSettings.timezone,
  )
    ? savedSettings.timezone
    : 'local',
};
// Agenda storage is versioned; a bare array is the legacy (v0) format.
function isStoredEventValid(event) {
  return (
    event &&
    typeof event.id === 'string' &&
    typeof event.title === 'string' &&
    isValidDateKey(event.date) &&
    (!event.time || isValidTime(event.time)) &&
    (event.note === undefined || typeof event.note === 'string')
  );
}
function readEvents() {
  const stored = storage.read('axx-agenda', []);
  const list = Array.isArray(stored) ? stored : Array.isArray(stored?.events) ? stored.events : [];
  return list.filter(isStoredEventValid).map((event) => ({ note: '', time: '', ...event }));
}
function saveEvents(list) {
  return storage.write('axx-agenda', { version: 1, events: list });
}
let events = readEvents();
// Holidays are computed once per year instead of once per calendar cell.
const holidayCache = new Map();
function getHolidays(year) {
  if (!holidayCache.has(year)) holidayCache.set(year, holidaysForYear(year));
  return holidayCache.get(year);
}
// Intl formatters are cached per (format, timezone) pair instead of being
// rebuilt on every one-second clock tick.
const formatterCache = new Map();
function getFormatters() {
  const key = `${settings.format24}|${settings.timezone}`;
  if (!formatterCache.has(key)) {
    const tz = settings.timezone === 'local' ? undefined : settings.timezone;
    formatterCache.set(key, {
      time: new Intl.DateTimeFormat('en-GB', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: settings.format24 ? 'h23' : 'h12',
        timeZone: tz,
      }),
      day: new Intl.DateTimeFormat('en-CA', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        timeZone: tz,
      }),
    });
  }
  return formatterCache.get(key);
}
// "Today" follows the timezone shown on the clock, so near midnight the
// calendar highlight, hero date and year progress never disagree with it.
function zonedToday(date = new Date()) {
  const values = Object.fromEntries(
    getFormatters()
      .day.formatToParts(date)
      .map((p) => [p.type, p.value]),
  );
  return new Date(Number(values.year), Number(values.month) - 1, Number(values.day), 12);
}
let now = new Date();
const initialToday = zonedToday(now);
let activeMonth = new Date(initialToday.getFullYear(), initialToday.getMonth(), 1, 12);
let selectedDate = dateKey(initialToday);
let currentDay = dateKey(initialToday);
let lastUpcomingMinuteStamp = '';
let accountUser = null;
let accountProfile = null;
let accountAvatarUrl = '';
let authMode = 'signin';
let passwordRecovery = false;
let profileLoadSequence = 0;
let draftAvatarPreset = 'leaf';
let holidayYear = activeMonth.getFullYear();
let toastTimer;
let pendingInstall = null;
let previousFocus;
let serviceWorkerPromise;
const systemMode = matchMedia('(prefers-color-scheme: dark)');

function saveSettings() {
  storage.write('axx-settings', settings);
}
function applySettings() {
  document.body.dataset.theme = settings.theme;
  document.body.dataset.mode =
    settings.mode === 'system' ? (systemMode.matches ? 'dark' : 'light') : settings.mode;
  $('meta[name="theme-color"]').content =
    document.body.dataset.mode === 'dark' ? '#141b18' : '#f8f9f5';
  document.querySelectorAll('[data-mode]').forEach((button) => {
    const active = button.dataset.mode === settings.mode;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', active);
  });
  $('#format-24').checked = settings.format24;
  $('#timezone-select').value = settings.timezone;
  $('#clock-format-button').textContent = settings.format24 ? '24 JAM' : '12 JAM';
  renderThemes();
  updateClock();
}
function toast(message) {
  clearTimeout(toastTimer);
  $('#toast span').textContent = message;
  $('#toast').hidden = false;
  toastTimer = setTimeout(() => {
    $('#toast').hidden = true;
  }, 4200);
}
function fullDate(date, options = {}) {
  return date.toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    ...options,
  });
}
function renderCalendar() {
  const year = activeMonth.getFullYear(),
    month = activeMonth.getMonth();
  $('#month-label').textContent = activeMonth.toLocaleDateString('id-ID', {
    month: 'long',
    year: 'numeric',
  });
  $('#calendar-grid').setAttribute('aria-label', `Tanggal ${$('#month-label').textContent}`);
  $('#month-caption').textContent = isCompleteHolidayYear(year)
    ? 'Ruang untuk rencana yang berarti.'
    : `Libur tetap saja · daftar lengkap tersedia untuk ${COMPLETE_HOLIDAY_YEARS.join('–')}.`;
  const days = monthDays(year, month);
  $('#calendar-grid').innerHTML = days
    .map((date) => {
      const key = dateKey(date);
      const isOutside = date.getMonth() !== month;
      const holiday = getHolidays(date.getFullYear())[key];
      const dayEvents = events.filter((event) => event.date === key);
      const classes = [
        'day',
        isOutside && 'outside',
        date.getDay() === 0 && 'sunday',
        holiday && 'holiday',
        key === currentDay && 'today',
        key === selectedDate && 'selected',
      ]
        .filter(Boolean)
        .join(' ');
      // Roving tabindex: only the selected day is a Tab stop; arrow keys
      // move within the grid (see the keydown handler below).
      return `<button class="${classes}" data-date="${key}" tabindex="${key === selectedDate ? '0' : '-1'}" aria-pressed="${key === selectedDate}" ${key === currentDay ? 'aria-current="date"' : ''} aria-label="${escapeHTML(fullDate(date))}${holiday ? `, ${escapeHTML(holiday)}` : ''}${dayEvents.length ? `, ${dayEvents.length} agenda` : ''}"><span class="day-number">${date.getDate()}</span><span class="day-indicators">${holiday ? '<i class="holiday-dot"></i>' : ''}${dayEvents.length ? '<i></i>' : ''}</span>${holiday && !isOutside ? `<span class="holiday-name">${escapeHTML(holiday.replace('Kelahiran Yesus Kristus (Natal)', 'Hari Natal').replace('Tahun Baru 2026 Masehi', 'Tahun Baru').replace('Tahun Baru 2027 Masehi', 'Tahun Baru'))}</span>` : ''}</button>`;
    })
    .join('');
  $('#previous-month').disabled = year <= 1900 && month === 0;
  $('#next-month').disabled = year >= 2100 && month === 11;
  renderSelected();
  renderUpcomingAgenda();
}
function selectDate(key) {
  selectedDate = key;
  const date = parseDate(key);
  if (
    date.getMonth() !== activeMonth.getMonth() ||
    date.getFullYear() !== activeMonth.getFullYear()
  )
    activeMonth = new Date(date.getFullYear(), date.getMonth(), 1, 12);
  renderCalendar();
}
function renderSelected() {
  const date = parseDate(selectedDate);
  $('#selected-date-short').textContent = date.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
  });
  const holiday = getHolidays(date.getFullYear())[selectedDate];
  const dayEvents = events
    .filter((event) => event.date === selectedDate)
    .sort((a, b) => (a.time || '').localeCompare(b.time || ''));
  let html = holiday
    ? `<div class="agenda-entry is-holiday"><i></i><div><h3>${escapeHTML(holiday)}</h3><p>Libur nasional · waktunya rehat</p></div></div>`
    : '';
  html += dayEvents
    .map(
      (event) =>
        `<div class="agenda-entry"><i></i><div><h3>${escapeHTML(event.title)}</h3><p>${event.time ? escapeHTML(event.time) : 'Sepanjang hari'}${event.note ? ` · ${escapeHTML(event.note)}` : ''}</p></div><button class="agenda-delete" data-delete="${escapeHTML(event.id)}" aria-label="Hapus agenda ${escapeHTML(event.title)}">${icon('trash-2')}</button></div>`,
    )
    .join('');
  if (!html)
    html = `<div class="empty-agenda"><span class="empty-icon">${icon('coffee')}</span><div><h3>Ruang untuk hal baru.</h3><p>Belum ada agenda. Mungkin ini<br>waktunya sedikit jeda?</p></div></div>`;
  $('#selected-content').innerHTML = html;
  refreshIcons();
}
const agendaTimeFormatterCache = new Map();
function currentAgendaTime() {
  const timeZone = settings.timezone === 'local' ? undefined : settings.timezone;
  const cacheKey = timeZone || 'local';
  if (!agendaTimeFormatterCache.has(cacheKey)) {
    agendaTimeFormatterCache.set(
      cacheKey,
      new Intl.DateTimeFormat('en-GB', {
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
        timeZone,
      }),
    );
  }
  const values = Object.fromEntries(
    agendaTimeFormatterCache
      .get(cacheKey)
      .formatToParts(now)
      .map((part) => [part.type, part.value]),
  );
  return `${values.hour}:${values.minute}`;
}
function normalizeSearchText(text) {
  return text
    .toLocaleLowerCase('id-ID')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '');
}
function renderUpcomingAgenda() {
  const todayKey = dateKey(zonedToday(now));
  const currentTime = currentAgendaTime();
  lastUpcomingMinuteStamp = `${todayKey}T${currentTime}`;
  const upcoming = upcomingEventsForDate(events, todayKey, currentTime);
  const query = $('#agenda-search').value.trim();
  const normalizedQuery = normalizeSearchText(query);
  const filtered = normalizedQuery
    ? upcoming.filter((event) =>
        normalizeSearchText(`${event.title} ${event.note || ''}`).includes(normalizedQuery),
      )
    : upcoming;

  $('#upcoming-count').textContent = normalizedQuery
    ? `${filtered.length} dari ${upcoming.length} agenda`
    : `${upcoming.length} agenda mendatang`;
  if (!filtered.length) {
    $('#upcoming-list').innerHTML = `<li class="upcoming-empty">${
      upcoming.length
        ? `Tidak ada agenda yang cocok dengan “${escapeHTML(query)}”.`
        : 'Belum ada agenda mendatang. Tambahkan rencana, lalu agenda itu muncul di sini.'
    }</li>`;
    return;
  }

  $('#upcoming-list').innerHTML = filtered
    .map((event) => {
      const date = parseDate(event.date);
      const dateLabel =
        event.date === todayKey
          ? 'Hari ini'
          : date.toLocaleDateString('id-ID', {
              weekday: 'short',
              day: 'numeric',
              month: 'short',
            });
      const timeLabel = event.time || 'Sepanjang hari';
      const accessibleLabel = `${event.title}, ${fullDate(date)}, ${timeLabel}`;
      return `<li><button type="button" class="upcoming-item" data-upcoming-date="${escapeHTML(event.date)}" aria-label="${escapeHTML(accessibleLabel)}"><span class="upcoming-when"><time datetime="${escapeHTML(event.date)}"><strong>${escapeHTML(dateLabel)}</strong></time><span>${escapeHTML(timeLabel)}</span></span><span class="upcoming-copy"><strong>${escapeHTML(event.title)}</strong><small>${escapeHTML(event.note || 'Lihat agenda di kalender')}</small></span><span class="upcoming-arrow" aria-hidden="true">↗</span></button></li>`;
    })
    .join('');
}
function navigateMonth(delta) {
  const next = new Date(activeMonth.getFullYear(), activeMonth.getMonth() + delta, 1, 12);
  if (next.getFullYear() < 1900 || next.getFullYear() > 2100) return;
  activeMonth = next;
  selectedDate = dateKey(activeMonth);
  renderCalendar();
}
function updateClock() {
  now = new Date();
  const parts = getFormatters().time.formatToParts(now);
  const values = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  $('#clock-hours').textContent = values.hour;
  $('#clock-minutes').textContent = values.minute;
  $('#clock-seconds').textContent = values.second;
  $('#clock').setAttribute(
    'aria-label',
    `Pukul ${values.hour}:${values.minute}:${values.second}${values.dayPeriod ? ' ' + values.dayPeriod : ''}`,
  );
  $('#clock-format-button').textContent = settings.format24
    ? '24 JAM'
    : values.dayPeriod?.toUpperCase() || '12 JAM';
  const tzOptions = settings.timezone === 'local' ? {} : { timeZone: settings.timezone };
  $('#clock-date').textContent = fullDate(now, tzOptions);
  const tz =
    settings.timezone === 'local'
      ? Intl.DateTimeFormat().resolvedOptions().timeZone
      : settings.timezone;
  const labels = {
    'Asia/Jakarta': 'WIB · Jakarta',
    'Asia/Makassar': 'WITA · Makassar',
    'Asia/Jayapura': 'WIT · Jayapura',
  };
  $('#clock-zone').textContent = labels[tz] || tz.split('/').at(-1).replaceAll('_', ' ');
  const todayKey = dateKey(zonedToday(now));
  if (todayKey !== currentDay) {
    currentDay = todayKey;
    renderCalendar();
    updateToday();
  }
  const minuteStamp = `${todayKey}T${currentAgendaTime()}`;
  if (minuteStamp !== lastUpcomingMinuteStamp) renderUpcomingAgenda();
}
function updateToday() {
  const today = zonedToday(now);
  $('#hero-date').textContent = fullDate(today);
  $('#copyright-year').textContent = today.getFullYear();
  const progress = yearProgress(today);
  $('#year-progress-title').textContent = `Perjalanan ${today.getFullYear()}`;
  $('#year-percent').textContent = `${progress.percent}%`;
  $('#year-progress').style.width = `${progress.percent}%`;
  $('#year-remaining').textContent =
    `${progress.remaining} hari lagi. Masih banyak cerita yang bisa dibuat.`;
}
function renderThemes() {
  $('#theme-grid').innerHTML = themeDefinitions
    .map((theme) => {
      const active = theme.id === settings.theme;
      const miniDays =
        ['S', 'S', 'R', 'K', 'J', 'S', 'M'].map((day) => `<b>${day}</b>`).join('') +
        Array.from(
          { length: 28 },
          (_, i) => `<span${i === 12 ? ' class="highlight"' : ''}>${i + 1}</span>`,
        ).join('');
      return `<button class="theme-card ${active ? 'active' : ''}" data-theme="${theme.id}" aria-pressed="${active}" aria-label="Terapkan tema ${theme.name}"><div class="theme-preview preview-${theme.id}" aria-hidden="true"><div class="mini-calendar"><div class="mini-title">Oktober 2026</div><div class="mini-days">${miniDays}</div></div></div><div class="theme-info"><div><h3>${theme.name}</h3><p>${theme.description}</p></div>${active ? `<span class="theme-check">${icon('check')}</span>` : `<span class="theme-swatch" style="background:${theme.color}"></span>`}</div></button>`;
    })
    .join('');
  refreshIcons();
}
const avatarPresets = {
  leaf: '🌿',
  sun: '☀️',
  moon: '🌙',
  flower: '🌼',
  coffee: '☕',
};
function setAvatarElement(element, preset, imageUrl = '') {
  element.replaceChildren();
  if (imageUrl) {
    const image = document.createElement('img');
    image.src = imageUrl;
    image.alt = '';
    element.append(image);
  } else {
    element.textContent = avatarPresets[preset] || avatarPresets.leaf;
  }
}
function updateAccountHeader() {
  const avatar = $('#account-avatar');
  const label = accountUser
    ? accountProfile?.display_name || accountUser.email?.split('@')[0] || 'Profil'
    : 'Masuk';
  setAvatarElement(avatar, accountProfile?.avatar_preset, accountAvatarUrl);
  $('#account-label').textContent = label;
  $('#account-open').setAttribute(
    'aria-label',
    accountUser ? `Buka profil ${label}` : 'Masuk ke akun axxcalender',
  );
}
function setAccountStatus(message, isError = false) {
  const status = $('#account-status');
  status.textContent = message;
  status.classList.toggle('is-error', isError);
}
function setAuthMode(mode) {
  authMode = mode;
  const labels = {
    signin: 'Masuk',
    signup: 'Buat akun',
    recovery: 'Simpan kata sandi baru',
  };
  $('#account-name-row').hidden = mode !== 'signup';
  $('#account-reset-password').hidden = mode !== 'signin';
  $('#account-password-label').textContent = mode === 'recovery' ? 'Kata sandi baru' : 'Kata sandi';
  $('#account-password').autocomplete = mode === 'signin' ? 'current-password' : 'new-password';
  $('#account-password').minLength = mode === 'recovery' || mode === 'signup' ? 8 : 1;
  $('#account-submit').textContent = labels[mode];
  document.querySelectorAll('[data-auth-mode]').forEach((button) => {
    const active = button.dataset.authMode === mode;
    button.hidden = mode === 'recovery';
    button.setAttribute('aria-pressed', active);
  });
  $('#account-mode-switch').hidden = mode === 'recovery';
  if (mode !== 'recovery') $('#account-password').value = '';
}
function renderAccountDialog() {
  const configured = authConfigured && Boolean(supabase);
  $('#account-config-required').hidden = configured;
  $('#account-auth-view').hidden = !configured || Boolean(accountUser && !passwordRecovery);
  $('#account-profile-view').hidden = !configured || !accountUser || passwordRecovery;
  if (configured && !passwordRecovery) setAuthMode(authMode === 'recovery' ? 'signin' : authMode);
  if (configured && passwordRecovery) setAuthMode('recovery');
}
function getInitialDisplayName(user) {
  return (
    user.user_metadata?.display_name?.trim() ||
    user.email?.split('@')[0] ||
    'Teman axxcalender'
  ).slice(0, 40);
}
async function getAvatarUrl(path) {
  if (!path) return '';
  const { data, error } = await supabase.storage.from('avatars').createSignedUrl(path, 604800);
  if (error) throw error;
  return data.signedUrl;
}
async function loadAccountProfile(user, sequence) {
  let { data, error } = await supabase
    .from('profiles')
    .select('id, display_name, avatar_preset, avatar_path')
    .eq('id', user.id)
    .maybeSingle();
  if (error) throw error;
  if (!data) {
    const result = await supabase
      .from('profiles')
      .upsert({ id: user.id, display_name: getInitialDisplayName(user), avatar_preset: 'leaf' })
      .select('id, display_name, avatar_preset, avatar_path')
      .single();
    data = result.data;
    error = result.error;
    if (error) throw error;
  }
  if (sequence !== profileLoadSequence) return;
  accountProfile = data;
  draftAvatarPreset = data.avatar_preset || 'leaf';
  $('#profile-email').textContent = user.email || '';
  $('#profile-display-name').value = data.display_name || getInitialDisplayName(user);
  document.querySelectorAll('[data-avatar-preset]').forEach((button) => {
    const active = !data.avatar_path && button.dataset.avatarPreset === draftAvatarPreset;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', active);
  });
  accountAvatarUrl = await getAvatarUrl(data.avatar_path);
  if (sequence !== profileLoadSequence) return;
  setAvatarElement($('#profile-avatar-preview'), draftAvatarPreset, accountAvatarUrl);
  updateAccountHeader();
}
async function setAccountSession(user) {
  const sequence = ++profileLoadSequence;
  accountUser = user;
  accountProfile = null;
  accountAvatarUrl = '';
  updateAccountHeader();
  renderAccountDialog();
  if (!user) return;
  $('#profile-email').textContent = user.email || '';
  $('#profile-display-name').value = getInitialDisplayName(user);
  setAvatarElement($('#profile-avatar-preview'), 'leaf');
  try {
    await loadAccountProfile(user, sequence);
    if (sequence === profileLoadSequence && !passwordRecovery) setAccountStatus('Profil siap.');
  } catch (error) {
    if (sequence === profileLoadSequence)
      setAccountStatus(
        error instanceof Error
          ? `Profil belum dapat dimuat: ${error.message}`
          : 'Profil belum dapat dimuat. Periksa konfigurasi database.',
        true,
      );
  }
}
function initializeAccount() {
  updateAccountHeader();
  renderAccountDialog();
  if (!authConfigured || !supabase) return;
  supabase.auth.onAuthStateChange((event, session) => {
    if (event === 'PASSWORD_RECOVERY') {
      passwordRecovery = true;
      setAuthMode('recovery');
      if (!$('#account-dialog').open) $('#account-dialog').showModal();
      setAccountStatus('Buat kata sandi baru untuk menyelesaikan pemulihan akun.');
    } else if (event === 'SIGNED_OUT') {
      passwordRecovery = false;
    }
    queueMicrotask(() => void setAccountSession(session?.user || null));
  });
  supabase.auth
    .getSession()
    .then(({ data, error }) => {
      if (error) throw error;
      return setAccountSession(data.session?.user || null);
    })
    .catch((error) => {
      setAccountStatus('Status akun belum dapat diperiksa. Periksa koneksi internet.', true);
      console.warn('Account session:', error);
    });
}
async function submitAccountForm(event) {
  event.preventDefault();
  if (!authConfigured || !supabase) return;
  const button = $('#account-submit');
  const email = $('#account-email').value.trim();
  const password = $('#account-password').value;
  button.disabled = true;
  setAccountStatus('');
  try {
    if (authMode === 'signin') {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      await setAccountSession(data.user);
      setAccountStatus('Berhasil masuk.');
    } else if (authMode === 'signup') {
      const displayName = $('#account-name').value.trim();
      if (!displayName) {
        $('#account-name').setCustomValidity('Isi nama tampilan terlebih dahulu.');
        $('#account-name').reportValidity();
        return;
      }
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: { display_name: displayName },
          emailRedirectTo: new URL(BASE_URL, location.origin).href,
        },
      });
      if (error) throw error;
      if (data.session) {
        await setAccountSession(data.user);
        setAccountStatus('Akun berhasil dibuat.');
      } else {
        setAuthMode('signin');
        setAccountStatus('Akun dibuat. Buka tautan konfirmasi yang dikirim ke emailmu.');
      }
    } else {
      const { data, error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      passwordRecovery = false;
      setAuthMode('signin');
      await setAccountSession(data.user);
      setAccountStatus('Kata sandi berhasil diperbarui.');
    }
  } catch (error) {
    setAccountStatus(
      error instanceof Error ? error.message : 'Permintaan akun belum berhasil. Coba lagi.',
      true,
    );
  } finally {
    button.disabled = false;
  }
}
async function sendPasswordReset() {
  if (!authConfigured || !supabase) return;
  const emailInput = $('#account-email');
  if (!emailInput.value.trim() || !emailInput.checkValidity()) {
    emailInput.reportValidity();
    return;
  }
  const button = $('#account-reset-password');
  button.disabled = true;
  try {
    const { error } = await supabase.auth.resetPasswordForEmail(emailInput.value.trim(), {
      redirectTo: new URL(BASE_URL, location.origin).href,
    });
    if (error) throw error;
    setAccountStatus('Tautan pemulihan dikirim jika email tersebut terdaftar.');
  } catch (error) {
    setAccountStatus(
      error instanceof Error ? error.message : 'Tautan pemulihan belum dapat dikirim.',
      true,
    );
  } finally {
    button.disabled = false;
  }
}
async function saveAccountProfile(event) {
  event.preventDefault();
  if (!accountUser || !supabase) return;
  const nameInput = $('#profile-display-name');
  const displayName = nameInput.value.trim();
  if (!displayName) {
    nameInput.setCustomValidity('Isi nama tampilan terlebih dahulu.');
    nameInput.reportValidity();
    return;
  }
  const button = $('#profile-save');
  button.disabled = true;
  setAccountStatus('Menyimpan profil…');
  const previousAvatarPath = accountProfile?.avatar_path || null;
  const avatarPath = document.querySelector('[data-avatar-preset].active')
    ? null
    : accountProfile?.avatar_path || null;
  try {
    const { data, error } = await supabase
      .from('profiles')
      .update({
        display_name: displayName,
        avatar_preset: draftAvatarPreset,
        avatar_path: avatarPath,
      })
      .eq('id', accountUser.id)
      .select('id, display_name, avatar_preset, avatar_path')
      .single();
    if (error) throw error;
    accountProfile = data;
    if (previousAvatarPath && previousAvatarPath !== data.avatar_path) {
      await supabase.storage.from('avatars').remove([previousAvatarPath]);
      accountAvatarUrl = '';
    }
    accountAvatarUrl = await getAvatarUrl(data.avatar_path);
    setAvatarElement($('#profile-avatar-preview'), data.avatar_preset, accountAvatarUrl);
    updateAccountHeader();
    setAccountStatus('Profil berhasil disimpan.');
  } catch (error) {
    setAccountStatus(
      error instanceof Error ? error.message : 'Profil belum dapat disimpan. Coba lagi.',
      true,
    );
  } finally {
    button.disabled = false;
  }
}
async function uploadAccountPhoto(event) {
  const file = event.target.files?.[0];
  event.target.value = '';
  if (!file || !accountUser || !supabase) return;
  const supportedTypes = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
  };
  if (!Object.hasOwn(supportedTypes, file.type)) {
    setAccountStatus('Pilih foto JPG, PNG, atau WebP.', true);
    return;
  }
  if (file.size > 3 * 1024 * 1024) {
    setAccountStatus('Ukuran foto maksimal 3 MB.', true);
    return;
  }
  const button = $('#profile-save');
  button.disabled = true;
  setAccountStatus('Mengunggah foto profil…');
  const oldPath = accountProfile?.avatar_path || null;
  const newPath = `${accountUser.id}/avatar.${supportedTypes[file.type]}`;
  let uploaded = false;
  let profileUpdated = false;
  try {
    const { error: uploadError } = await supabase.storage.from('avatars').upload(newPath, file, {
      cacheControl: '3600',
      contentType: file.type,
      upsert: true,
    });
    if (uploadError) throw uploadError;
    uploaded = true;
    const { data, error } = await supabase
      .from('profiles')
      .update({ avatar_path: newPath })
      .eq('id', accountUser.id)
      .select('id, display_name, avatar_preset, avatar_path')
      .single();
    if (error) throw error;
    profileUpdated = true;
    if (oldPath && oldPath !== newPath) await supabase.storage.from('avatars').remove([oldPath]);
    accountProfile = data;
    document.querySelectorAll('[data-avatar-preset]').forEach((presetButton) => {
      presetButton.classList.remove('active');
      presetButton.setAttribute('aria-pressed', 'false');
    });
    accountAvatarUrl = await getAvatarUrl(newPath);
    setAvatarElement($('#profile-avatar-preview'), data.avatar_preset, accountAvatarUrl);
    updateAccountHeader();
    setAccountStatus('Foto profil berhasil disimpan.');
  } catch (error) {
    if (uploaded && !profileUpdated && newPath !== oldPath)
      await supabase.storage.from('avatars').remove([newPath]);
    setAccountStatus(
      error instanceof Error ? error.message : 'Foto belum dapat diunggah. Coba lagi.',
      true,
    );
  } finally {
    button.disabled = false;
  }
}
function openAgenda() {
  $('#agenda-form').reset();
  $('#agenda-date').value = selectedDate;
  $('#agenda-date').min = '1900-01-01';
  $('#agenda-date').max = '2100-12-31';
  $('#agenda-dialog').showModal();
  $('#agenda-title').focus();
}
function openSettings() {
  previousFocus = document.activeElement;
  $('#settings-overlay').hidden = false;
  $('#settings-panel').hidden = false;
  $('#settings-open').setAttribute('aria-expanded', 'true');
  $('.app-shell').inert = true;
  document.body.style.overflow = 'hidden';
  updateNotificationStatus();
  $('#settings-close').focus();
}
function closeSettings() {
  $('#settings-overlay').hidden = true;
  $('#settings-panel').hidden = true;
  $('#settings-open').setAttribute('aria-expanded', 'false');
  $('.app-shell').inert = false;
  document.body.style.overflow = '';
  previousFocus?.focus();
}
function renderHolidays() {
  $('#holiday-year').textContent = holidayYear;
  $('#holiday-previous').disabled = holidayYear <= 1900;
  $('#holiday-next').disabled = holidayYear >= 2100;
  const yearHolidays = getHolidays(holidayYear);
  $('#holiday-list').innerHTML = Object.entries(yearHolidays)
    .map(([key, title]) => {
      const date = parseDate(key);
      return `<div class="holiday-item"><span>${date.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' })}</span><div><h3>${escapeHTML(title)}</h3><p>${date.toLocaleDateString('id-ID', { weekday: 'long' })}</p></div></div>`;
    })
    .join('');
  $('#holiday-source').innerHTML = isCompleteHolidayYear(holidayYear)
    ? `${Object.keys(yearHolidays).length} hari libur nasional ${holidayYear}, sesuai SKB 3 Menteri. Tidak termasuk cuti bersama. Jadwal dapat berubah mengikuti ketetapan pemerintah. Informasi resmi: <a href="https://www.kemenkopmk.go.id/" target="_blank" rel="noopener noreferrer">Kemenko PMK ↗</a>.`
    : `Daftar lengkap hari libur tersedia untuk ${COMPLETE_HOLIDAY_YEARS.join('–')}. Tahun ini hanya menampilkan 5 hari libur dengan tanggal tetap; hari besar keagamaan yang berpindah tanggal belum dimasukkan. Bukan daftar lengkap.`;
}
function notificationSupport() {
  return 'Notification' in window && 'serviceWorker' in navigator && window.isSecureContext;
}
function updateNotificationStatus() {
  if (!notificationSupport()) {
    $('#notification-status').textContent =
      'Browser ini belum mendukung. Coba Chrome/Edge atau aplikasi Layar Utama di iOS.';
    $('#test-notification').disabled = true;
    return;
  }
  const statuses = {
    default: 'Izin belum diberikan',
    granted: 'Izin diberikan · siap untuk tes',
    denied: 'Diblokir · ubah izin melalui pengaturan browser',
  };
  $('#notification-status').textContent = statuses[Notification.permission];
  $('#test-notification').disabled = Notification.permission === 'denied';
  $('#test-notification').innerHTML =
    icon('bell') +
    (Notification.permission === 'granted' ? 'Kirim notifikasi tes' : 'Izinkan & tes notifikasi');
  refreshIcons();
}
async function testNotification() {
  if (!notificationSupport()) {
    toast('Notifikasi tidak didukung di browser ini.');
    return;
  }
  const button = $('#test-notification');
  button.disabled = true;
  try {
    // Permission must be requested directly within the user gesture, especially on iOS.
    const permission =
      Notification.permission === 'default'
        ? await Notification.requestPermission()
        : Notification.permission;
    if (permission !== 'granted') {
      toast('Izin notifikasi belum diberikan. Periksa izin browser.');
      return;
    }
    const registration = await Promise.race([
      serviceWorkerPromise.then(() => navigator.serviceWorker.ready),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('service worker timeout')), 8000),
      ),
    ]);
    await registration.showNotification('Hari baik dimulai di sini. 🌿', {
      body: 'Halo dari axxcalender! Notifikasi perangkatmu sudah aktif. Ini adalah notifikasi tes.',
      icon: `${BASE_URL}icon-192.png`,
      badge: `${BASE_URL}icon-192.png`,
      tag: `axx-test-${Date.now()}`,
      data: { url: BASE_URL },
    });
    toast('Notifikasi dikirim ke sistem perangkat. Periksa pusat notifikasi.');
  } catch (error) {
    console.warn('Notification test failed:', error);
    toast('Notifikasi gagal dikirim. Periksa dukungan browser dan izin perangkat.');
  } finally {
    updateNotificationStatus();
  }
}

$('#previous-month').addEventListener('click', () => navigateMonth(-1));
$('#next-month').addEventListener('click', () => navigateMonth(1));
$('#today-button').addEventListener('click', () => selectDate(dateKey(zonedToday())));
let lastSwipeNavigationAt = 0;
$('#calendar-grid').addEventListener('click', (event) => {
  // A swipe ends with a synthetic click on the origin cell; ignore it so
  // it cannot undo the month navigation that the swipe just performed.
  if (Date.now() - lastSwipeNavigationAt < 400) return;
  const button = event.target.closest('[data-date]');
  if (button) selectDate(button.dataset.date);
});
$('#calendar-grid').addEventListener('keydown', (event) => {
  const button = event.target.closest('[data-date]');
  if (!button || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
  event.preventDefault();
  const date = parseDate(button.dataset.date);
  date.setDate(
    date.getDate() + { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key],
  );
  if (date.getFullYear() < 1900 || date.getFullYear() > 2100) return;
  selectDate(dateKey(date));
  $(`[data-date="${dateKey(date)}"]`)?.focus();
});
let swipeStart;
$('#calendar-grid').addEventListener(
  'touchstart',
  (event) => {
    swipeStart = { x: event.touches[0].clientX, y: event.touches[0].clientY };
  },
  { passive: true },
);
$('#calendar-grid').addEventListener(
  'touchend',
  (event) => {
    if (!swipeStart) return;
    const dx = event.changedTouches[0].clientX - swipeStart.x,
      dy = event.changedTouches[0].clientY - swipeStart.y;
    if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      lastSwipeNavigationAt = Date.now();
      navigateMonth(dx < 0 ? 1 : -1);
    }
    swipeStart = null;
  },
  { passive: true },
);
$('#month-picker-open').addEventListener('click', () => {
  $('#month-input').value = dateKey(activeMonth).slice(0, 7);
  $('#month-dialog').showModal();
});
$('#month-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const [year, month] = $('#month-input').value.split('-').map(Number);
  if (year < 1900 || year > 2100 || month < 1 || month > 12) return;
  activeMonth = new Date(year, month - 1, 1, 12);
  selectedDate = dateKey(activeMonth);
  renderCalendar();
  $('#month-dialog').close();
});
$('#theme-grid').addEventListener('click', (event) => {
  const button = event.target.closest('[data-theme]');
  if (!button) return;
  settings.theme = button.dataset.theme;
  saveSettings();
  applySettings();
  toast(`Tema ${themeDefinitions.find((theme) => theme.id === settings.theme).name} diterapkan.`);
});
$('#settings-open').addEventListener('click', openSettings);
$('#settings-close').addEventListener('click', closeSettings);
$('#settings-overlay').addEventListener('click', closeSettings);
$('#settings-panel').addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    event.preventDefault();
    closeSettings();
  }
  if (event.key !== 'Tab') return;
  const focusable = [
    ...$('#settings-panel').querySelectorAll('button:not(:disabled), select, input, a[href]'),
  ];
  const first = focusable[0],
    last = focusable.at(-1);
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
});
document.querySelectorAll('[data-mode]').forEach((button) =>
  button.addEventListener('click', () => {
    settings.mode = button.dataset.mode;
    saveSettings();
    applySettings();
  }),
);
systemMode.addEventListener('change', () => {
  if (settings.mode === 'system') applySettings();
});
$('#format-24').addEventListener('change', (event) => {
  settings.format24 = event.target.checked;
  saveSettings();
  applySettings();
});
$('#clock-format-button').addEventListener('click', () => {
  settings.format24 = !settings.format24;
  saveSettings();
  applySettings();
});
$('#timezone-select').addEventListener('change', (event) => {
  settings.timezone = event.target.value;
  saveSettings();
  // "Today" may move to another date in the newly selected timezone.
  currentDay = dateKey(zonedToday());
  updateClock();
  renderCalendar();
  updateToday();
});
$('#agenda-search').addEventListener('input', renderUpcomingAgenda);
$('#upcoming-list').addEventListener('click', (event) => {
  const item = event.target.closest('[data-upcoming-date]');
  if (!item) return;
  selectDate(item.dataset.upcomingDate);
  $('#calendar').scrollIntoView({
    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    block: 'start',
  });
});
$('#upcoming-add').addEventListener('click', () => {
  if (selectedDate < dateKey(zonedToday(now))) selectDate(dateKey(zonedToday(now)));
  openAgenda();
});
$('#account-open').addEventListener('click', () => {
  renderAccountDialog();
  if (!$('#account-dialog').open) $('#account-dialog').showModal();
  $('#account-open').setAttribute('aria-expanded', 'true');
  if (accountUser && !accountProfile) setAccountStatus('Memuat profil…');
});
$('#account-dialog').addEventListener('close', () => {
  $('#account-open').setAttribute('aria-expanded', 'false');
});
document.querySelectorAll('[data-auth-mode]').forEach((button) =>
  button.addEventListener('click', () => {
    setAuthMode(button.dataset.authMode);
    setAccountStatus('');
  }),
);
$('#account-auth-form').addEventListener('submit', submitAccountForm);
$('#account-name').addEventListener('input', () => $('#account-name').setCustomValidity(''));
$('#account-reset-password').addEventListener('click', sendPasswordReset);
$('#account-signout').addEventListener('click', async () => {
  if (!supabase) return;
  const button = $('#account-signout');
  button.disabled = true;
  try {
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
    passwordRecovery = false;
    setAccountStatus('Kamu sudah keluar dari akun.');
    await setAccountSession(null);
  } catch (error) {
    setAccountStatus(error instanceof Error ? error.message : 'Belum berhasil keluar.', true);
  } finally {
    button.disabled = false;
  }
});
$('#profile-form').addEventListener('submit', saveAccountProfile);
$('#profile-display-name').addEventListener('input', () =>
  $('#profile-display-name').setCustomValidity(''),
);
document.querySelectorAll('[data-avatar-preset]').forEach((button) =>
  button.addEventListener('click', () => {
    draftAvatarPreset = button.dataset.avatarPreset;
    document.querySelectorAll('[data-avatar-preset]').forEach((option) => {
      const active = option === button;
      option.classList.toggle('active', active);
      option.setAttribute('aria-pressed', active);
    });
    setAvatarElement($('#profile-avatar-preview'), draftAvatarPreset);
    setAccountStatus('Avatar dipilih. Simpan profil untuk menerapkan perubahan.');
  }),
);
$('#profile-photo-open').addEventListener('click', () => $('#profile-photo-input').click());
$('#profile-photo-input').addEventListener('change', uploadAccountPhoto);
$('#test-notification').addEventListener('click', testNotification);
$('#add-agenda').addEventListener('click', openAgenda);
$('#cta-agenda').addEventListener('click', () => {
  selectDate(dateKey(zonedToday()));
  openAgenda();
});
$('#agenda-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const title = $('#agenda-title').value.trim();
  if (!title) {
    $('#agenda-title').setCustomValidity('Tulis rencana kamu terlebih dahulu.');
    $('#agenda-title').reportValidity();
    return;
  }
  const date = $('#agenda-date').value;
  if (!isValidDateKey(date)) {
    $('#agenda-date').setCustomValidity('Pilih tanggal yang valid.');
    $('#agenda-date').reportValidity();
    return;
  }
  $('#agenda-date').setCustomValidity('');
  const time = $('#agenda-time').value;
  const newEvent = {
    id: createEventId(),
    title,
    date,
    time: time && isValidTime(time) ? time : '',
    note: $('#agenda-note').value.trim(),
  };
  if (!saveEvents([...events, newEvent])) {
    toast('Penyimpanan browser penuh atau diblokir. Agenda belum disimpan.');
    return;
  }
  events.push(newEvent);
  selectDate(newEvent.date);
  $('#agenda-dialog').close();
  toast('Satu rencana baik berhasil disimpan.');
});
$('#agenda-title').addEventListener('input', () => $('#agenda-title').setCustomValidity(''));
$('#agenda-date').addEventListener('input', () => $('#agenda-date').setCustomValidity(''));
$('#selected-content').addEventListener('click', (event) => {
  const button = event.target.closest('[data-delete]');
  if (!button) return;
  const next = events.filter((item) => item.id !== button.dataset.delete);
  if (!saveEvents(next)) {
    toast('Perubahan belum disimpan. Penyimpanan browser diblokir.');
    return;
  }
  events = next;
  renderCalendar();
  toast('Agenda dihapus. Ruang untuk rencana baru.');
});
$('#holiday-open').addEventListener('click', () => {
  holidayYear = activeMonth.getFullYear();
  renderHolidays();
  $('#holiday-dialog').showModal();
});
$('#holiday-previous').addEventListener('click', () => {
  if (holidayYear > 1900) {
    holidayYear--;
    renderHolidays();
  }
});
$('#holiday-next').addEventListener('click', () => {
  if (holidayYear < 2100) {
    holidayYear++;
    renderHolidays();
  }
});
document
  .querySelectorAll('[data-close-dialog]')
  .forEach((button) => button.addEventListener('click', () => button.closest('dialog').close()));
document.querySelectorAll('dialog').forEach((dialog) =>
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) {
      const bounds = dialog.getBoundingClientRect();
      if (
        event.clientX < bounds.left ||
        event.clientX > bounds.right ||
        event.clientY < bounds.top ||
        event.clientY > bounds.bottom
      )
        dialog.close();
    }
  }),
);
let pendingBackupEvents = null;
$('#backup-export').addEventListener('click', () => {
  const backup = createAgendaBackup(events);
  const blob = new Blob([JSON.stringify(backup, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `axxcalender-backup-${dateKey(new Date())}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast(`Cadangan JSON dibuat · ${events.length} agenda.`);
});
$('#backup-import-trigger').addEventListener('click', () => $('#backup-file').click());
$('#backup-file').addEventListener('change', async (event) => {
  const file = event.target.files?.[0];
  event.target.value = '';
  if (!file) return;
  if (file.size > 5 * 1024 * 1024) {
    toast('Ukuran file cadangan maksimal 5 MB.');
    return;
  }
  try {
    pendingBackupEvents = parseAgendaBackup(await file.text());
    $('#backup-summary').textContent =
      `File berisi ${pendingBackupEvents.length} agenda. Saat ini ada ${events.length} agenda di perangkat ini.`;
    $('#backup-dialog').showModal();
  } catch (error) {
    pendingBackupEvents = null;
    toast(error instanceof Error ? error.message : 'File cadangan tidak dapat dibaca.');
  }
});
function applyAgendaBackup(mode) {
  if (!pendingBackupEvents) return;
  let nextEvents;
  let importedCount;
  let skippedCount = 0;
  if (mode === 'replace') {
    nextEvents = pendingBackupEvents;
    importedCount = nextEvents.length;
  } else {
    const knownIds = new Set(events.map((item) => item.id));
    const imported = pendingBackupEvents.filter((item) => {
      if (knownIds.has(item.id)) {
        skippedCount++;
        return false;
      }
      knownIds.add(item.id);
      return true;
    });
    importedCount = imported.length;
    nextEvents = [...events, ...imported];
  }
  if (!saveEvents(nextEvents)) {
    toast('Penyimpanan browser penuh atau diblokir. Agenda belum dipulihkan.');
    return;
  }
  events = nextEvents;
  pendingBackupEvents = null;
  $('#backup-dialog').close();
  renderCalendar();
  if (mode === 'replace') {
    toast(`Agenda diganti dengan ${importedCount} agenda.`);
  } else {
    const skippedMessage = skippedCount ? ` · ${skippedCount} duplikat dilewati` : '';
    toast(`${importedCount} agenda ditambahkan${skippedMessage}.`);
  }
}
$('#backup-merge').addEventListener('click', () => applyAgendaBackup('merge'));
$('#backup-replace').addEventListener('click', () => applyAgendaBackup('replace'));
$('#backup-dialog').addEventListener('close', () => {
  pendingBackupEvents = null;
});
$('#export-agenda').addEventListener('click', () => {
  if (!events.length) {
    toast('Tambahkan agenda sebelum mengekspor.');
    return;
  }
  const blob = new Blob([makeICS(events)], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob),
    link = document.createElement('a');
  link.href = url;
  link.download = 'axxcalender-agenda.ics';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast('Agenda diekspor. Impor file ke aplikasi kalender favoritmu.');
});
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  pendingInstall = event;
  $('#install-note').textContent =
    'Pasang ke layar utama untuk membuka axxcalender seperti aplikasi. Agenda tetap tersimpan di perangkat ini.';
});
window.addEventListener('appinstalled', () => {
  pendingInstall = null;
  $('#install-note').textContent = 'axxcalender sudah terpasang di perangkat ini.';
  toast('axxcalender berhasil dipasang.');
});
$('#install-button').addEventListener('click', async () => {
  if (pendingInstall) {
    const prompt = pendingInstall;
    await prompt.prompt();
    await prompt.userChoice;
    pendingInstall = null;
  } else if (matchMedia('(display-mode: standalone)').matches || navigator.standalone)
    toast('axxcalender sudah dibuka sebagai aplikasi.');
  else {
    $('#install-note').textContent =
      'iPhone: Safari → Bagikan → Tambahkan ke Layar Utama. Android/desktop: menu browser → Instal aplikasi atau Tambahkan ke layar utama. Opsi tergantung dukungan browser.';
  }
});
// Smooth navigation also exposes which section is active to assistive technology.
const observer = new IntersectionObserver(
  (entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      document.querySelectorAll('.main-nav a').forEach((a) => {
        const active = a.hash === `#${entry.target.id}`;
        a.classList.toggle('active', active);
        if (active) a.setAttribute('aria-current', 'location');
        else a.removeAttribute('aria-current');
      });
    });
  },
  { rootMargin: '-10% 0px -45% 0px', threshold: 0.1 },
);
observer.observe($('#calendar'));
observer.observe($('#themes'));

initializeAccount();
applySettings();
renderCalendar();
updateToday();
refreshIcons();
// Self-correcting tick aligned to wall-clock second boundaries.
function scheduleClock() {
  setTimeout(
    () => {
      updateClock();
      scheduleClock();
    },
    1000 - (Date.now() % 1000),
  );
}
scheduleClock();
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    updateClock();
    updateToday();
  }
});
serviceWorkerPromise =
  'serviceWorker' in navigator && window.isSecureContext
    ? navigator.serviceWorker.register(`${BASE_URL}sw.js`)
    : Promise.reject(new Error('Service worker not supported'));
serviceWorkerPromise.catch((error) => console.warn('Service worker:', error.message));
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
// The app renders synchronously, so the loader is only a short brand
// flourish now instead of an artificial 1.3 s wait.
setTimeout(
  () => {
    $('#loader').classList.add('loaded');
    $('#loader').setAttribute('aria-hidden', 'true');
  },
  reducedMotion ? 0 : 350,
);
