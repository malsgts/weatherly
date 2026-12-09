import { DEFAULT_LOCATION, QUICK_LOCATIONS, temperature, speed, direction, uvLevel, condition, formatTime, forecastDay, nextHours, forecastUrl, validLocation, icon, weatherIcon } from './weather.js';

const $ = (id) => document.getElementById(id);
const text = (id, value) => { $(id).textContent = value; };
function stored(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } }
function save(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* Storage is optional. */ } }
const remembered = stored('weatherly-location', DEFAULT_LOCATION);
let location = validLocation(remembered) ? remembered : DEFAULT_LOCATION;
let unit = stored('weatherly-unit', 'c') === 'f' ? 'f' : 'c';
let data;
let weatherRequest;
let searchRequest;
let searchTimer;
let selectedResult = -1;
let results = [];
let loadedLocation;
let searchGeneration = 0;
let locationGeneration = 0;

document.querySelectorAll('[data-icon]').forEach((element) => { element.innerHTML = icon(element.dataset.icon); });
$('hero-weather').innerHTML = weatherIcon('partly', true);
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
function notice(message, retry = false) {
  const element = $('notice');
  element.replaceChildren();
  element.hidden = !message;
  if (!message) return;
  const label = document.createElement('span'); label.textContent = message; element.append(label);
  if (retry) {
    const button = document.createElement('button'); button.type = 'button'; button.textContent = 'Try again'; button.addEventListener('click', () => loadWeather(location)); element.append(button);
  }
}
function renderUnits() { document.querySelectorAll('[data-unit]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.unit === unit))); }
function renderQuickLocations() {
  $('quick-locations').innerHTML = QUICK_LOCATIONS.map((item, i) => `<button class="quick-city ${Math.abs(item.latitude - location.latitude) < 0.02 && Math.abs(item.longitude - location.longitude) < 0.02 ? 'selected' : ''}" type="button" data-quick="${i}"><span class="city-dot"></span><span>${esc(item.name)}<span class="city-country">${esc(item.country)}</span></span>${icon('sun')}</button>`).join('');
}
function renderWeather() {
  if (!data) return;
  const current = data.current;
  const daily = data.daily;
  const timezone = data.timezone || 'UTC';
  const currentLocation = loadedLocation || location;
  text('location-name', currentLocation.name);
  text('location-detail', currentLocation.country || `${currentLocation.latitude.toFixed(2)}°, ${currentLocation.longitude.toFixed(2)}°`);
  text('today-date', new Intl.DateTimeFormat('en-US', { timeZone: timezone, weekday: 'long', month: 'short', day: 'numeric' }).format(new Date(current.time * 1000)));
  const currentCondition = condition(current.weather_code, current.is_day !== 0);
  text('temperature', temperature(current.temperature_2m, unit));
  text('condition', currentCondition[0]);
  $('hero-weather').innerHTML = weatherIcon(currentCondition[1], true);
  text('feels-like', `${temperature(current.apparent_temperature, unit)}°`);
  text('high', `${temperature(daily.temperature_2m_max[0], unit)}°`);
  text('low', `${temperature(daily.temperature_2m_min[0], unit)}°`);
  text('wind', speed(current.wind_speed_10m, unit));
  text('wind-unit', unit === 'f' ? 'mph' : 'km/h');
  text('wind-description', `From the ${direction(current.wind_direction_10m)} · ${current.wind_speed_10m < 12 ? 'Light breeze' : current.wind_speed_10m < 29 ? 'Breezy' : 'Windy'}`);
  text('humidity', current.relative_humidity_2m ?? '—');
  $('humidity-fill').style.width = `${Math.min(100, Math.max(0, current.relative_humidity_2m || 0))}%`;
  text('humidity-description', current.relative_humidity_2m == null ? 'Humidity unavailable' : current.relative_humidity_2m < 30 ? 'On the dry side' : current.relative_humidity_2m <= 60 ? 'A comfortable balance' : 'A little moisture in the air');
  const rain = daily.precipitation_probability_max[0];
  text('rain', rain ?? '—');
  text('rain-description', rain == null ? 'Rain probability unavailable' : rain < 20 ? 'Leave the umbrella at home' : rain < 50 ? 'A few showers are possible' : 'An umbrella might come in handy');
  const uv = daily.uv_index_max[0];
  const [uvLabel, uvDescription] = uvLevel(uv);
  text('uv', uv == null ? '—' : uv.toFixed(1)); text('uv-label', uvLabel); text('uv-description', uvDescription);
  $('uv-marker').style.left = `${Math.min(98, (uv || 0) / 12 * 100)}%`;
  text('updated-at', `Updated ${formatTime(current.time, timezone)} · Local time`);
  text('live-label', Date.now() / 1000 - current.time > 7200 ? 'Earlier forecast' : 'Latest forecast');
  const hours = nextHours(data.hourly, current.time);
  $('hourly-list').innerHTML = hours.map((hour, i) => `<article class="hour-item"><div class="hour-time">${i === 0 ? 'Now' : esc(formatTime(hour.time, timezone, { minute: undefined }))}</div><div class="hour-icon" title="${esc(condition(hour.code, hour.isDay)[0])}">${weatherIcon(condition(hour.code, hour.isDay)[1])}</div><div class="hour-temp">${temperature(hour.temperature, unit)}°</div><div class="hour-rain">${icon('drop')}${esc(hour.rain ?? '—')}%</div></article>`).join('');
  $('hourly-list').scrollLeft = 0;
  const lows = daily.temperature_2m_min.filter(Number.isFinite);
  const highs = daily.temperature_2m_max.filter(Number.isFinite);
  const min = Math.min(...lows); const range = Math.max(1, Math.max(...highs) - min);
  $('daily-list').innerHTML = daily.time.map((time, i) => {
    const low = daily.temperature_2m_min[i], high = daily.temperature_2m_max[i];
    const summary = condition(daily.weather_code[i]);
    const weekday = i === 0 ? 'Today' : forecastDay(current.time, timezone, i);
    return `<div class="day-row"><span class="day-name">${esc(weekday)}</span><span class="day-weather" aria-label="${esc(summary[0])}">${weatherIcon(summary[1])}</span><span class="day-description">${esc(summary[0])}</span><div class="day-temperatures"><span>${temperature(low, unit)}°</span><span class="temp-track"><i data-left="${Number.isFinite(low) ? (low - min) / range * 100 : 0}" data-width="${Number.isFinite(high) && Number.isFinite(low) ? Math.max(6, (high - low) / range * 100) : 0}"></i></span><span>${temperature(high, unit)}°</span></div><span class="day-rain">${icon('drop')}${esc(daily.precipitation_probability_max[i] ?? '—')}%</span></div>`;
  }).join('');
  // Set bar geometry through the CSSOM so the CSP needs no 'unsafe-inline' styles.
  $('daily-list').querySelectorAll('.temp-track i').forEach((bar) => { bar.style.left = `${Number(bar.dataset.left)}%`; bar.style.width = `${Number(bar.dataset.width)}%`; });
  const sunrise = daily.sunrise[0], sunset = daily.sunset[0];
  text('sunrise', formatTime(sunrise, timezone)); text('sunset', formatTime(sunset, timezone));
  const duration = sunset - sunrise;
  text('daylight', duration > 0 ? `${Math.floor(duration / 3600)}h ${Math.round(duration % 3600 / 60)}m of daylight today` : 'Daylight times unavailable at this location');
  const fraction = Math.max(0, Math.min(1, (current.time - sunrise) / (sunset - sunrise)));
  const angle = Math.PI * (1 - fraction);
  $('sun-position').setAttribute('transform', `translate(${160 + 140 * Math.cos(angle)} ${137 - 115 * Math.sin(angle)})`);
  $('sun-position').style.opacity = current.time >= sunrise && current.time <= sunset ? '1' : '.35';
  renderUnits(); renderQuickLocations(); updateHourButtons();
}
function validateForecast(payload) {
  const dailyKeys = ['time', 'temperature_2m_max', 'temperature_2m_min', 'weather_code', 'sunrise', 'sunset', 'uv_index_max', 'precipitation_probability_max'];
  return payload?.current && Number.isFinite(payload.current.time) && Number.isFinite(payload.current.temperature_2m) && payload.daily && dailyKeys.every((key) => Array.isArray(payload.daily[key]) && payload.daily[key].length > 0) && Array.isArray(payload.hourly?.time);
}
async function loadWeather(target) {
  const generation = ++locationGeneration;
  weatherRequest?.abort();
  const controller = new AbortController(); weatherRequest = controller;
  location = target;
  document.body.classList.add('loading'); $('weather-content').setAttribute('aria-busy', 'true'); $('refresh').disabled = true;
  notice('');
  if (!data) { text('location-name', target.name); text('location-detail', target.country || 'Your current location'); }
  const timeout = setTimeout(() => controller.abort(new Error('timeout')), 18000);
  try {
    const response = await fetch(forecastUrl(target), { signal: controller.signal });
    if (!response.ok) throw new Error(`weather-${response.status}`);
    const payload = await response.json();
    if (!validateForecast(payload)) throw new Error('incomplete-forecast');
    if (generation !== locationGeneration) return;
    data = payload; loadedLocation = target; save('weatherly-location', target); renderWeather();
  } catch (error) {
    if (generation !== locationGeneration) return;
    if (data && loadedLocation) location = loadedLocation;
    notice(`We couldn’t load ${target.name}’s weather. ${data ? 'Your previous forecast is still displayed. ' : ''}Check your connection and try again.`, false);
    const retry = document.createElement('button'); retry.type = 'button'; retry.textContent = 'Try again'; retry.addEventListener('click', () => loadWeather(target)); $('notice').append(retry);
    if (!data) { text('condition', 'Weather is taking a moment'); text('live-label', 'Unavailable'); text('updated-at', 'Waiting for a connection'); }
  } finally {
    clearTimeout(timeout);
    if (generation === locationGeneration) { document.body.classList.remove('loading'); $('weather-content').setAttribute('aria-busy', 'false'); $('refresh').disabled = false; }
  }
}
function closeSearch() {
  clearTimeout(searchTimer); searchRequest?.abort(); searchGeneration++;
  $('search-results').hidden = true; $('city-search').setAttribute('aria-expanded', 'false'); $('city-search').removeAttribute('aria-activedescendant'); selectedResult = -1;
}
function showSearchMessage(message) { $('search-results').innerHTML = `<div class="search-message" role="status">${esc(message)}</div>`; $('search-results').hidden = false; $('city-search').setAttribute('aria-expanded', 'true'); }
async function searchCity(query, generation) {
  const controller = new AbortController(); searchRequest = controller;
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const url = new URL('https://geocoding-api.open-meteo.com/v1/search'); url.search = new URLSearchParams({ name: query, count: '6', language: 'en', format: 'json' });
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw new Error('search-failed');
    const payload = await response.json();
    if (generation !== searchGeneration) return;
    results = (payload.results || []).filter(validLocation); selectedResult = -1;
    if (!results.length) return showSearchMessage('No cities found. Try a nearby city or add the country.');
    $('search-results').innerHTML = results.map((item, index) => `<button id="result-${index}" class="search-result" type="button" role="option" aria-selected="false" data-result="${index}">${icon('pin')}<span>${esc(item.name)}<small>${esc([item.admin1, item.country].filter(Boolean).join(', '))}</small></span></button>`).join('');
    $('search-results').hidden = false; $('city-search').setAttribute('aria-expanded', 'true');
  } catch (error) { if (generation === searchGeneration) showSearchMessage('City search is unavailable. Try a quick location or search again.'); }
  finally { clearTimeout(timeout); }
}
function chooseResult(index) { const target = results[index]; if (!target) return; closeSearch(); $('city-search').value = ''; loadWeather(target); }
$('city-search').addEventListener('input', (event) => {
  clearTimeout(searchTimer); searchRequest?.abort(); const generation = ++searchGeneration;
  const query = event.target.value.trim(); selectedResult = -1; results = [];
  if (query.length < 2) { closeSearch(); return; }
  showSearchMessage('Looking for your city…'); searchTimer = setTimeout(() => searchCity(query, generation), 320);
});
$('city-search').addEventListener('keydown', (event) => {
  if (event.key === 'Escape') return closeSearch();
  if (['ArrowDown', 'ArrowUp'].includes(event.key) && results.length && !$('search-results').hidden) {
    event.preventDefault(); selectedResult = (selectedResult + (event.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length;
    document.querySelectorAll('[data-result]').forEach((item, i) => item.setAttribute('aria-selected', String(i === selectedResult)));
    $('city-search').setAttribute('aria-activedescendant', `result-${selectedResult}`);
  }
  if (event.key === 'Enter' && !$('search-results').hidden && results.length) { event.preventDefault(); chooseResult(selectedResult < 0 ? 0 : selectedResult); }
});
$('search-results').addEventListener('click', (event) => { const option = event.target.closest('[data-result]'); if (option) chooseResult(Number(option.dataset.result)); });
document.addEventListener('click', (event) => { if (!event.target.closest('.search-wrap')) closeSearch(); });
document.addEventListener('keydown', (event) => { if (event.key === '/' && !['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) { event.preventDefault(); $('city-search').focus(); } });
$('quick-locations').addEventListener('click', (event) => { const button = event.target.closest('[data-quick]'); if (button) { closeSearch(); loadWeather(QUICK_LOCATIONS[Number(button.dataset.quick)]); } });
document.querySelectorAll('[data-unit]').forEach((button) => button.addEventListener('click', () => { unit = button.dataset.unit; save('weatherly-unit', unit); renderUnits(); renderWeather(); }));
$('refresh').addEventListener('click', () => loadWeather(location));
$('locate').addEventListener('click', () => {
  if (!window.isSecureContext) return notice('Your browser needs HTTPS to share your location. You can still search for any city.');
  if (!navigator.geolocation) return notice('Your browser doesn’t support location sharing. Search for your city above.');
  const generation = ++locationGeneration; weatherRequest?.abort();
  $('locate').disabled = true; notice('Finding your location…');
  navigator.geolocation.getCurrentPosition((position) => {
    $('locate').disabled = false;
    if (generation !== locationGeneration) return;
    loadWeather({ name: 'My location', country: 'Your local weather', latitude: position.coords.latitude, longitude: position.coords.longitude });
  }, (error) => {
    $('locate').disabled = false;
    if (generation !== locationGeneration) return;
    document.body.classList.remove('loading'); $('weather-content').setAttribute('aria-busy', 'false'); $('refresh').disabled = false;
    notice(error.code === 1 ? 'Location access is off. Enable it in your browser, or search for your city.' : 'We couldn’t find your location. Try again or search for a city.');
  }, { timeout: 12000, maximumAge: 300000, enableHighAccuracy: false });
});
function updateHourButtons() { const element = $('hourly-list'); $('hours-prev').disabled = element.scrollLeft < 3; $('hours-next').disabled = element.scrollLeft + element.clientWidth >= element.scrollWidth - 3; }
$('hours-prev').addEventListener('click', () => $('hourly-list').scrollBy({ left: -400, behavior: 'smooth' }));
$('hours-next').addEventListener('click', () => $('hourly-list').scrollBy({ left: 400, behavior: 'smooth' }));
$('hourly-list').addEventListener('scroll', updateHourButtons, { passive: true }); window.addEventListener('resize', updateHourButtons);
document.querySelectorAll('.nav-item').forEach((link) => link.addEventListener('click', () => { document.querySelectorAll('.nav-item').forEach((item) => { item.classList.remove('active'); item.removeAttribute('aria-current'); }); link.classList.add('active'); link.setAttribute('aria-current', 'location'); }));
renderUnits(); renderQuickLocations();
text('today-date', new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'America/Guatemala' }).format(new Date()));
loadWeather(location);
setInterval(() => { if (!document.hidden && !$('locate').disabled) loadWeather(location); }, 15 * 60 * 1000);
