-- Theme lineup refresh: retire USA, OpenAI Pride, Index, Tide and Signal; add Midnight, High contrast,
-- Reader, Gruvbox, Rosé Pine and light modes for GPT and Trash. Saved preferences move to the closest theme.
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_theme_preference_check;

UPDATE users SET theme_preference = CASE theme_preference
  WHEN 'openai-pride' THEN 'dark'
  WHEN 'usa' THEN 'dark'
  WHEN 'index-light' THEN 'reader-light'
  WHEN 'index-dark' THEN 'reader-dark'
  WHEN 'linen' THEN 'reader-light'
  WHEN 'sunset-light' THEN 'reader-light'
  WHEN 'rose-dawn' THEN 'reader-light'
  WHEN 'copper-slate-light' THEN 'reader-light'
  WHEN 'linen-dark' THEN 'reader-dark'
  WHEN 'sunset' THEN 'reader-dark'
  WHEN 'rose-dusk' THEN 'reader-dark'
  WHEN 'ember-noir' THEN 'reader-dark'
  WHEN 'copper-slate' THEN 'reader-dark'
  WHEN 'tide-light' THEN 'light'
  WHEN 'signal-light' THEN 'light'
  WHEN 'moonlit-garden-light' THEN 'light'
  WHEN 'jade-paper' THEN 'light'
  WHEN 'moss-studio' THEN 'light'
  WHEN 'aurora-light' THEN 'light'
  WHEN 'alpine-frost' THEN 'light'
  WHEN 'blueprint-light' THEN 'light'
  WHEN 'graphite' THEN 'light'
  WHEN 'tide-dark' THEN 'dark'
  WHEN 'signal-dark' THEN 'dark'
  WHEN 'moonlit-garden' THEN 'dark'
  WHEN 'jade-night' THEN 'dark'
  WHEN 'moss-studio-dark' THEN 'dark'
  WHEN 'aurora' THEN 'dark'
  WHEN 'alpine-night' THEN 'dark'
  WHEN 'blueprint' THEN 'dark'
  WHEN 'graphite-dark' THEN 'dark'
  ELSE theme_preference
END
WHERE theme_preference IN ('openai-pride', 'usa', 'index-light', 'index-dark', 'linen', 'sunset-light', 'rose-dawn', 'copper-slate-light', 'linen-dark', 'sunset', 'rose-dusk', 'ember-noir', 'copper-slate', 'tide-light', 'signal-light', 'moonlit-garden-light', 'jade-paper', 'moss-studio', 'aurora-light', 'alpine-frost', 'blueprint-light', 'graphite', 'tide-dark', 'signal-dark', 'moonlit-garden', 'jade-night', 'moss-studio-dark', 'aurora', 'alpine-night', 'blueprint', 'graphite-dark');

ALTER TABLE users ALTER COLUMN theme_preference SET DEFAULT 'dark';
ALTER TABLE users ADD CONSTRAINT users_theme_preference_check
  CHECK (theme_preference IN (
    'system',
    'light',
    'dark',
    'google-classic',
    'google-dark',
    'midnight',
    'contrast-light',
    'contrast-dark',
    'reader-light',
    'reader-dark',
    'viber',
    'github-light',
    'github-dark',
    'gruvbox-light',
    'gruvbox-dark',
    'rose-pine-dawn',
    'rose-pine-moon',
    'dracula',
    'nord-light',
    'nord',
    'solarized-light',
    'solarized-dark',
    'tokyo-day',
    'tokyo-night',
    'catppuccin-latte',
    'catppuccin-mocha',
    'gpt-light',
    'gpt',
    'trash-light',
    'trash'
  ));
