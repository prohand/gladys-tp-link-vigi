// -----------------------------------------------------------------------------
// Texts shown by the code (action messages, widget content), in the four
// languages of the manifest. Multi-language objects are picked by the core;
// `pick` is for the strings the code formats itself.
// -----------------------------------------------------------------------------

export const LANGUAGES = ['en', 'fr', 'de', 'es'];

const LOCALES = Object.fromEntries(LANGUAGES.map((language) => [language, language]));

export const DETECTION_LABELS = {
  motion: { en: 'Motion', fr: 'Mouvement', de: 'Bewegung', es: 'Movimiento' },
  person: { en: 'Person', fr: 'Personne', de: 'Person', es: 'Persona' },
  vehicle: { en: 'Vehicle', fr: 'Véhicule', de: 'Fahrzeug', es: 'Vehículo' },
  line_crossing: {
    en: 'Line crossing',
    fr: 'Franchissement de ligne',
    de: 'Linienüberquerung',
    es: 'Cruce de línea',
  },
  intrusion: { en: 'Intrusion', fr: 'Intrusion', de: 'Eindringen', es: 'Intrusión' },
  tamper: { en: 'Tampering', fr: 'Sabotage', de: 'Sabotage', es: 'Sabotaje' },
  loitering: { en: 'Loitering', fr: 'Rôdeur', de: 'Herumlungern', es: 'Merodeo' },
  audio_anomaly: {
    en: 'Abnormal sound',
    fr: 'Son anormal',
    de: 'Ungewöhnliches Geräusch',
    es: 'Sonido anómalo',
  },
  smart_event: {
    en: 'Smart detection',
    fr: 'Détection intelligente',
    de: 'Intelligente Erkennung',
    es: 'Detección inteligente',
  },
};

export const TEXTS = {
  online: { en: 'Online', fr: 'En ligne', de: 'Online', es: 'En línea' },
  offline: { en: 'Unreachable', fr: 'Injoignable', de: 'Nicht erreichbar', es: 'Inaccesible' },
  pending: {
    en: 'Not found yet',
    fr: 'Pas encore trouvée',
    de: 'Noch nicht gefunden',
    es: 'Aún no encontrada',
  },
};

/** The text of `language`, English as a fallback. */
export function pick(texts, language) {
  const short = String(language ?? 'en')
    .slice(0, 2)
    .toLowerCase();
  return texts[short] ?? texts.en;
}

/** Same text in every language, built by `fn(language)`. */
export function translate(fn) {
  return Object.fromEntries(LANGUAGES.map((language) => [language, fn(language)]));
}

/** "5 min ago" in the user's language. */
export function relativeTime(at, now, language) {
  const seconds = Math.round((at - now) / 1000);
  const format = new Intl.RelativeTimeFormat(pick(LOCALES, language), {
    numeric: 'auto',
    style: 'short',
  });
  if (Math.abs(seconds) < 60) {
    return format.format(seconds, 'second');
  }
  if (Math.abs(seconds) < 3600) {
    return format.format(Math.round(seconds / 60), 'minute');
  }
  if (Math.abs(seconds) < 86400) {
    return format.format(Math.round(seconds / 3600), 'hour');
  }
  return format.format(Math.round(seconds / 86400), 'day');
}
