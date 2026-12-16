// The weather for the place the phone last reported. It comes from Open-Meteo
// (https://open-meteo.com), which needs no account. The place is kept to two
// decimals, about a kilometre, and nothing else about the phone is sent.

const fs = require('fs');
const path = require('path');

const KEEP_MS = 10 * 60 * 1000;   // ask again at most every ten minutes

class Weather {
  constructor(folder) {
    this.file = path.join(folder, 'place.json');
    this.place = null;
    this.latest = null;
    this.at = 0;
    try { this.place = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch (e) { /* no place yet */ }
  }

  setPlace(lat, lon, name) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return;
    const place = { lat: Math.round(lat * 100) / 100, lon: Math.round(lon * 100) / 100, name: typeof name === 'string' ? name.slice(0, 60) : '' };
    const moved = !this.place || this.place.lat !== place.lat || this.place.lon !== place.lon;
    this.place = place;
    if (moved) this.at = 0;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(place));
  }

  async get() {
    if (!this.place) return {};
    if (!this.latest || Date.now() - this.at > KEEP_MS) {
      try {
        this.latest = await this.fetch();
        this.at = Date.now();
      } catch (e) {
        if (!this.latest) return {};   // offline, and nothing from before
      }
    }
    return { place: this.place.name, ...this.latest };
  }

  async fetch() {
    const q = new URLSearchParams({
      latitude: this.place.lat, longitude: this.place.lon, timezone: 'auto', forecast_days: 4,
      current: 'temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,is_day,wind_speed_10m,wind_direction_10m,precipitation',
      daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,uv_index_max,sunrise,sunset',
    });
    const res = await fetch('https://api.open-meteo.com/v1/forecast?' + q, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error('weather ' + res.status);
    const w = await res.json();
    const c = w.current, d = w.daily;
    return {
      now: {
        temp: c.temperature_2m, feels: c.apparent_temperature, humidity: c.relative_humidity_2m,
        code: c.weather_code, day: c.is_day === 1, wind: c.wind_speed_10m, windFrom: c.wind_direction_10m, rain: c.precipitation,
      },
      today: { rainChance: d.precipitation_probability_max[0], uv: d.uv_index_max[0], sunrise: d.sunrise[0], sunset: d.sunset[0], high: d.temperature_2m_max[0], low: d.temperature_2m_min[0] },
      days: d.time.slice(1).map((date, i) => ({ date, code: d.weather_code[i + 1], high: d.temperature_2m_max[i + 1], low: d.temperature_2m_min[i + 1], rainChance: d.precipitation_probability_max[i + 1] })),
    };
  }
}

module.exports = { Weather };
