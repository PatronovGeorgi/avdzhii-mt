// Open-Meteo forecast for Malko Tarnovo (42.0, 27.53), cached 1h in memory.

export interface EventWeather {
  temp: number;
  tempMin: number;
  tempMax: number;
  windSpeed: number;
  windDirection: number;
  precipitation: number;
  fog: boolean;
  sunrise: string;
  sunset: string;
}

interface CacheEntry {
  fetchedAt: number;
  data: Map<string, EventWeather>;
}

const CACHE_TTL = 60 * 60 * 1000;
const FOG_VISIBILITY_M = 1000;

let cache: CacheEntry | null = null;
let inflight: Promise<Map<string, EventWeather>> | null = null;

// Meteorological degrees → Bulgarian compass letters.
export function windDirBG(deg: number): string {
  const dirs = ['С', 'ССИ', 'СИ', 'ИСИ', 'И', 'ИЮИ', 'ЮИ', 'ЮЮИ', 'Ю', 'ЮЮЗ', 'ЮЗ', 'ЗЮЗ', 'З', 'ЗСЗ', 'СЗ', 'ССЗ'];
  return dirs[Math.round(deg / 22.5) % 16];
}

async function fetchForecast(): Promise<Map<string, EventWeather>> {
  const now = Date.now();
  if (cache && now - cache.fetchedAt < CACHE_TTL) return cache.data;
  if (inflight) return inflight;

  inflight = (async () => {
    const url =
      'https://api.open-meteo.com/v1/forecast?latitude=42&longitude=27.53' +
      '&hourly=temperature_2m,precipitation_probability,visibility,wind_speed_10m,wind_direction_10m' +
      '&daily=temperature_2m_max,temperature_2m_min,sunrise,sunset,wind_speed_10m_max,wind_direction_10m_dominant' +
      '&wind_speed_unit=kmh&timezone=Europe%2FSofia&forecast_days=16';
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Open-Meteo error ${res.status}`);
    const json = await res.json();
    const map = new Map<string, EventWeather>();
    const d = json.daily;
    const h = json.hourly;
    for (let i = 0; i < d.time.length; i++) {
      const date = d.time[i];
      // Meeting is in the morning — take the hourly values for that day's
      // 08:00 local time (index 8 of the day's 24 hourly entries).
      const dayStart = i * 24;
      const hourIdx = Math.min(dayStart + 8, h.time.length - 1);
      const visibility = h.visibility?.[hourIdx];
      map.set(date, {
        temp: h.temperature_2m[hourIdx],
        tempMin: d.temperature_2m_min[i],
        tempMax: d.temperature_2m_max[i],
        windSpeed: h.wind_speed_10m[hourIdx],
        windDirection: h.wind_direction_10m[hourIdx],
        precipitation: h.precipitation_probability[hourIdx] ?? 0,
        fog: typeof visibility === 'number' ? visibility < FOG_VISIBILITY_M : false,
        sunrise: d.sunrise[i].slice(11, 16),
        sunset: d.sunset[i].slice(11, 16),
      });
    }
    cache = { fetchedAt: now, data: map };
    return map;
  })().finally(() => {
    inflight = null;
  });

  return inflight;
}

export async function getEventWeather(dateISO: string): Promise<EventWeather | null> {
  try {
    const map = await fetchForecast();
    return map.get(dateISO) ?? null;
  } catch (err) {
    throw err instanceof Error ? err : new Error('Грешка при зареждане на времето.');
  }
}

export function weatherLine(w: EventWeather): string {
  return (
    `${Math.round(w.temp)}°` +
    ` (мин ${Math.round(w.tempMin)}° / макс ${Math.round(w.tempMax)}°)` +
    ` · вятър ${windDirBG(w.windDirection)} ${Math.round(w.windSpeed)} км/ч` +
    ` · дъжд ${w.precipitation}%` +
    (w.fog ? ' · мъгла' : '') +
    ` · изгрев ${w.sunrise}` +
    ` · залез ${w.sunset}`
  );
}
