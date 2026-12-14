/**
 * Account details that rides need.
 *
 * The phone number is asked for once, after a successful first sign-in, when
 * the profile has none. It is saved in `profiles.phone` through the Supabase SDK
 * and reused by ride booking. No OTP codes or passwords are stored here.
 */
import { currentUser, loadProfile, savePhone, normalizePhone, profileError } from './auth.js';
import { getSettings, saveSettings } from './storage.js';
import { modal, toast } from './ui.js';
import { t } from './i18n.js';

const PROMPT_FLAG = 'phonePromptUser';

export async function phoneMissing() {
  const user = await currentUser().catch(() => null);
  if (!user) return false;
  const profile = await loadProfile().catch(() => null);
  if (profileError()) return false;
  return !profile?.phone;
}

/**
 * Ask for the account phone number when it is missing.
 * `force` asks again even after the user skipped the prompt once.
 */
let activePrompt = null;

export function promptForPhone(options = {}) {
  if (activePrompt) return activePrompt;
  activePrompt = runPrompt(options).finally(() => {
    activePrompt = null;
  });
  return activePrompt;
}

async function runPrompt({ force = false } = {}) {
  const user = await currentUser().catch(() => null);
  if (!user) return null;

  const profile = await loadProfile().catch(() => null);
  // A backend/RLS failure is reported elsewhere. Do not show a prompt that
  // cannot be saved.
  if (profileError()) return null;
  if (profile?.phone) return normalizePhone(profile.phone);

  if (!force) {
    const settings = await getSettings().catch(() => ({}));
    if (settings[PROMPT_FLAG] === user.id) return null;
  }

  const result = await modal({
    title: t('phone.promptTitle'),
    body: `<div class="stack-sm">
      <p class="muted">${t('phone.promptBody')}</p>
      <label class="field"><span>${t('phone.promptLabel')}</span>
        <input class="input" name="phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="01XXXXXXXXX">
      </label>
      <p class="hint-line">${t('phone.promptHint')}</p>
    </div>`,
    confirmText: t('app.save'),
    cancelText: t('phone.skip')
  });

  if (!result) {
    await saveSettings({ [PROMPT_FLAG]: user.id }).catch(() => {});
    return null;
  }

  if (!normalizePhone(result.phone)) {
    toast(t('phone.invalid'), 'bad');
    return null;
  }

  try {
    const saved = await savePhone(result.phone);
    toast(t('phone.saved'), 'good');
    return saved;
  } catch (err) {
    toast(err?.message || t('phone.invalid'), 'bad');
    return null;
  }
}
