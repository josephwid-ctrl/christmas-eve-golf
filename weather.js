/* Christmas Eve forecast for the course, from Open-Meteo (free, no key).
   Forecasts reach 16 days ahead, so the day's forecast appears from about
   8-9 December. Cached for 30 minutes so the weather service isn't hammered. */
'use strict';
const BASE = process.env.WEATHER_URL || 'https://api.open-meteo.com/v1/forecast';
let cache = { at: 0, data: null };

function daysBetween(a, b) { return Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 86400000); }
function todayUK() { if (process.env.WEATHER_TODAY) return process.env.WEATHER_TODAY; return new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' }); }

async function forecast(course, date) {
  const today = todayUK();
  const ahead = daysBetween(today, date);
  if (ahead < 0) return { status: 'past', date };
  if (ahead > 15) {
    const from = new Date(Date.parse(date + 'T12:00:00Z') - 15 * 86400000).toISOString().slice(0, 10);
    return { status: 'pending', date, availableFrom: from };
  }
  if (cache.data && Date.now() - cache.at < 30 * 60000) return cache.data;
  const q = new URLSearchParams({
    latitude: course.lat, longitude: course.lng, timezone: 'Europe/London', wind_speed_unit: 'mph',
    start_date: date, end_date: date,
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max',
    hourly: 'temperature_2m,precipitation_probability,weather_code'
  });
  try {
    const r = await fetch(BASE + '?' + q, { signal: AbortSignal.timeout(8000) });
    const j = await r.json();
    if (!r.ok || j.error || !j.daily) throw new Error(j.reason || 'bad response');
    const d = j.daily;
    const hours = [];
    (j.hourly.time || []).forEach((t, i) => {
      const hh = Number(t.slice(11, 13));
      if ([8, 10, 12, 14].includes(hh)) hours.push({ hour: hh, temp: Math.round(j.hourly.temperature_2m[i]), rain: j.hourly.precipitation_probability[i], code: j.hourly.weather_code[i] });
    });
    const data = { status: 'ok', date, updated: Date.now(),
      day: { code: d.weather_code[0], max: Math.round(d.temperature_2m_max[0]), min: Math.round(d.temperature_2m_min[0]),
        rain: d.precipitation_probability_max[0], wind: Math.round(d.wind_speed_10m_max[0]) }, hours };
    cache = { at: Date.now(), data };
    return data;
  } catch (e) {
    if (cache.data) return cache.data;          // keep showing the last good forecast
    return { status: 'unavailable', date };
  }
}
module.exports = { forecast };
