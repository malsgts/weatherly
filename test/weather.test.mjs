import test from 'node:test';
import assert from 'node:assert/strict';
import { temperature, speed, direction, uvLevel, condition, formatTime, forecastDay, nextHours, forecastUrl, validLocation } from '../public/weather.js';

test('temperature and wind units handle freezing, negatives, and missing data', () => {
  assert.equal(temperature(0, 'f'), 32); assert.equal(temperature(-40, 'f'), -40);
  assert.equal(temperature(22.7), 23); assert.equal(temperature(null), '—');
  assert.equal(speed(16.09344, 'f'), 10); assert.equal(speed(undefined), '—');
});
test('WMO codes distinguish night, fog, freezing rain, snow, and thunderstorms', () => {
  assert.equal(condition(0, false)[1], 'moon'); assert.equal(condition(48)[1], 'fog');
  assert.equal(condition(66)[1], 'rain'); assert.equal(condition(86)[1], 'snow');
  assert.equal(condition(99)[1], 'storm'); assert.equal(condition(null)[0], 'Weather unavailable');
});
test('hour selection includes this hour across midnight but never wraps an exhausted forecast', () => {
  const hourly = { time: [0, 3600, 7200, 10800], temperature_2m: [10, 11, 12, 13], precipitation_probability: [0, 10, 20, 30] };
  assert.deepEqual(nextHours(hourly, 5500, 2).map((h) => h.time), [3600, 7200]);
  assert.deepEqual(nextHours(hourly, 20000), []);
});
test('times are formatted in the forecast location instead of the browser timezone', () => {
  assert.equal(formatTime(Date.UTC(2026, 0, 1, 2) / 1000, 'America/Guatemala'), '8:00 PM');
  assert.equal(formatTime(null, 'UTC'), '—');
});
test('daily weekdays advance correctly across daylight-saving transitions', () => {
  const thursday = Date.UTC(2026, 9, 22, 0) / 1000;
  assert.deepEqual(Array.from({ length: 7 }, (_, i) => forecastDay(thursday, 'Atlantic/Canary', i)), ['Thu', 'Fri', 'Sat', 'Sun', 'Mon', 'Tue', 'Wed']);
});
test('location and forecast inputs use valid coordinates and explicit epoch times', () => {
  assert.ok(validLocation({ name: 'Guatemala City', latitude: 14.6, longitude: -90.5 }));
  assert.ok(!validLocation({ name: 'invalid', latitude: 100, longitude: 0 }));
  const url = forecastUrl({ latitude: 14.6, longitude: -90.5 });
  assert.equal(url.searchParams.get('timeformat'), 'unixtime'); assert.equal(url.searchParams.get('forecast_days'), '7');
  assert.equal(url.searchParams.get('timezone'), 'auto');
  assert.equal(direction(359), 'N'); assert.equal(direction(90), 'E');
  assert.equal(uvLevel(8)[0], 'Very high'); assert.equal(uvLevel(null)[0], 'Unavailable');
});
