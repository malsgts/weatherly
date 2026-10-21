export const DEFAULT_LOCATION = { name: 'Guatemala City', country: 'Guatemala', latitude: 14.6349, longitude: -90.5069 };
export const QUICK_LOCATIONS = [DEFAULT_LOCATION, { name: 'Antigua Guatemala', country: 'Guatemala', latitude: 14.5611, longitude: -90.7344 }, { name: 'New York', country: 'United States', latitude: 40.7128, longitude: -74.0060 }, { name: 'London', country: 'United Kingdom', latitude: 51.5074, longitude: -0.1278 }];
export function temperature(value, unit = 'c') { return Number.isFinite(value) ? Math.round(unit === 'f' ? value * 9 / 5 + 32 : value) : '—'; }
export function speed(value, unit = 'c') { return Number.isFinite(value) ? Math.round(unit === 'f' ? value / 1.609344 : value) : '—'; }
export function direction(degrees) { return Number.isFinite(degrees) ? ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(degrees / 45) % 8] : '—'; }
export function uvLevel(value) { return value == null ? ['Unavailable', 'Peak UV unavailable'] : value < 3 ? ['Low', 'A little gentle sunshine'] : value < 6 ? ['Moderate', 'Sunscreen is a good idea'] : value < 8 ? ['High', 'Find some shade at midday'] : value < 11 ? ['Very high', 'Extra sun protection today'] : ['Extreme', 'Limit time in direct sun']; }
export function condition(code, isDay = true) {
  if (code === 0) return [isDay ? 'Clear skies' : 'Clear night', isDay ? 'sun' : 'moon'];
  if ([1, 2].includes(code)) return ['Partly cloudy', isDay ? 'partly' : 'moon-cloud'];
  if (code === 3) return ['Cloudy', 'cloud'];
  if ([45, 48].includes(code)) return ['Foggy', 'fog'];
  if ([51, 53, 55, 56, 57].includes(code)) return ['Light drizzle', 'rain'];
  if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return ['Rain showers', 'rain'];
  if ([71, 73, 75, 77, 85, 86].includes(code)) return ['Snow', 'snow'];
  if ([95, 96, 99].includes(code)) return ['Thunderstorms', 'storm'];
  return ['Weather unavailable', 'cloud'];
}
export function formatTime(unix, timezone, options = {}) {
  return Number.isFinite(unix) ? new Intl.DateTimeFormat('en-US', { timeZone: timezone, hour: 'numeric', minute: '2-digit', ...options }).format(new Date(unix * 1000)) : '—';
}
export function forecastDay(unix, timezone, offset) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: timezone, year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(new Date(unix * 1000));
  const part = (type) => Number(parts.find((item) => item.type === type).value);
  // Advance calendar dates, not 24-hour instants: DST can repeat a weekday.
  const date = new Date(Date.UTC(part('year'), part('month') - 1, part('day') + offset));
  return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short' }).format(date);
}
export function nextHours(hourly, now, count = 24) {
  if (!hourly?.time?.length) return [];
  const index = hourly.time.findIndex((time) => time > now - 3600);
  if (index < 0) return [];
  return hourly.time.slice(index, index + count).map((time, offset) => {
    const i = index + offset;
    return { time, temperature: hourly.temperature_2m?.[i], rain: hourly.precipitation_probability?.[i], code: hourly.weather_code?.[i], isDay: hourly.is_day?.[i] !== 0 };
  });
}
export function forecastUrl(location) {
  const url = new URL('https://api.open-meteo.com/v1/forecast');
  url.search = new URLSearchParams({ latitude: location.latitude, longitude: location.longitude, current: 'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code,wind_speed_10m,wind_direction_10m', hourly: 'temperature_2m,precipitation_probability,weather_code,is_day', daily: 'weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,uv_index_max,precipitation_probability_max', timezone: 'auto', timeformat: 'unixtime', forecast_days: '7' });
  return url;
}
export function validLocation(value) { return value && typeof value.name === 'string' && value.name.length <= 150 && Number.isFinite(value.latitude) && Math.abs(value.latitude) <= 90 && Number.isFinite(value.longitude) && Math.abs(value.longitude) <= 180; }
export function icon(name, extraClass = '') {
  const paths = {
    search: '<circle cx="10.8" cy="10.8" r="6.5"/><path d="m16 16 4.5 4.5"/>',
    grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 11h18m-13 4h1m6 0h1m-8 3h1"/>',
    pin: '<path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',
    locate: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.5"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3"/>',
    wind: '<path d="M3 8h12a3 3 0 1 0-3-3M3 12h16a3 3 0 1 1-3 3M3 16h6a3 3 0 1 1-3 3"/>',
    drop: '<path d="M12 3s-7 8-7 12a7 7 0 0 0 14 0c0-4-7-12-7-12Z"/><path d="M8 15a4 4 0 0 0 3 4"/>',
    umbrella: '<path d="M3 12a9 9 0 0 1 18 0H3Zm9-9v16a3 3 0 0 0 6 0"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5"/>',
    sunrise: '<path d="M3 17h18M5 13a7 7 0 0 1 14 0M12 2v5m-3-2 3-3 3 3M2 10l2 1m16 0 2-1M4 21h16"/>',
    sunset: '<path d="M3 17h18M5 13a7 7 0 0 1 14 0M12 2v5m-3-2 3 3 3-3M2 10l2 1m16 0 2-1M4 21h16"/>',
    refresh: '<path d="M20 7a9 9 0 1 0 1 8M20 3v5h-5"/>',
    'chevron-left': '<path d="m14 6-6 6 6 6"/>',
    'chevron-right': '<path d="m10 6 6 6-6 6"/>'
  };
  return `<svg class="${extraClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || paths.sun}</svg>`;
}
export function weatherIcon(name, hero = false) {
  const sun = '<g fill="#edc363" stroke="#e9bf60" stroke-width="2.3" stroke-linecap="round"><circle cx="40" cy="36" r="15"/><path d="M40 10v-5m0 57v5M14 36H9m57 0h5M21 17l-4-4m42 42 4 4M21 55l-4 4m42-42 4-4"/></g>';
  const moon = '<path d="M53 12a25 25 0 1 0 15 43 26 26 0 0 1-15-43" fill="#d6dda9"/>';
  const cloud = `<path d="M25 66a15 15 0 0 1-1-30 20 20 0 0 1 38-6 18 18 0 0 1 8 35Z" fill="${hero ? '#dfe8de' : '#d5e1de'}"/><path d="M26 65h44" stroke="#c4d4cd" stroke-width="1"/>`;
  let shape = name === 'sun' ? `<g transform="translate(9 10)">${sun}</g>` : name === 'moon' ? moon : name === 'partly' ? sun + cloud : name === 'moon-cloud' ? `<g transform="translate(-4 -4)">${moon}</g>` + cloud : cloud;
  if (['rain', 'storm'].includes(name)) shape += '<g stroke="#8caeac" stroke-width="3" stroke-linecap="round"><path d="m29 74-3 8m18-8-3 8m18-8-3 8"/></g>';
  if (name === 'storm') shape += '<path d="m48 56-9 16h9l-5 14 18-21H50l7-9" fill="#e6bd61"/>';
  if (name === 'snow') shape += '<g fill="#a8c5c8"><circle cx="27" cy="78" r="3"/><circle cx="44" cy="82" r="3"/><circle cx="62" cy="77" r="3"/></g>';
  if (name === 'fog') shape += '<path d="M19 74h52M25 82h40" stroke="#b2c2b5" stroke-width="3" stroke-linecap="round"/>';
  return `<svg viewBox="0 0 90 90" aria-hidden="true">${shape}</svg>`;
}
