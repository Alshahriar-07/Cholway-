import { signInWithEmail, verifyEmailCode, signInWithPassword, signOut } from '../auth.js';
import { supabaseConfigured } from '../config.js';
import { setState } from '../state.js';
import { goBack, navigate } from '../router.js';
import { icon, esc, toast, notice } from '../ui.js';

export async function render(view) {
  view.innerHTML = `<div class="page" aria-label="সাইন ইন">
    <div class="page-head">
      <button class="back-btn" id="backBtn" aria-label="ফিরে যান">${icon('back')}</button>
      <h1>সাইন ইন</h1>
    </div>
    ${supabaseConfigured ? '' : notice('Supabase কনফিগার করা হয়নি। VITE_SUPABASE_URL ও VITE_SUPABASE_ANON_KEY সেট করলে সাইন ইন চালু হবে। গেস্ট মোডেও অ্যাপের সব লোকাল ফিচার কাজ করে।', 'warn')}

    <div class="form-panel mt">
      <label class="field"><span>ইমেইল</span>
        <input class="input" id="email" type="email" inputmode="email" autocomplete="email" placeholder="you@example.com">
      </label>
      <button class="primary-btn" id="sendCode" ${supabaseConfigured ? '' : 'disabled'}>ইমেইল কোড পাঠান</button>
      <div id="codeBox" hidden>
        <label class="field mt-sm"><span>ইমেইলে আসা কোড</span>
          <input class="input" id="code" inputmode="numeric" autocomplete="one-time-code" placeholder="৬ ডিজিট"></label>
        <button class="secondary-btn mt-sm" id="verify">কোড যাচাই করুন</button>
      </div>
      <div class="divider"></div>
      <details>
        <summary class="muted tiny" style="min-height:44px;display:flex;align-items:center">পাসওয়ার্ড দিয়ে সাইন ইন</summary>
        <div class="stack-sm mt-sm">
          <label class="field"><span>পাসওয়ার্ড</span>
            <input class="input" id="password" type="password" autocomplete="current-password"></label>
          <button class="secondary-btn" id="passwordSignIn" ${supabaseConfigured ? '' : 'disabled'}>পাসওয়ার্ড দিয়ে সাইন ইন</button>
        </div>
      </details>
    </div>

    <button class="text-btn mt" id="guest">গেস্ট হিসেবে চালিয়ে যান</button>
    <p class="hint-line">সাইন ইন করলে রিপোর্ট, ভোট ও সংরক্ষিত স্থান সার্ভারে সংরক্ষিত হয়।</p>
  </div>`;

  view.querySelector('#backBtn').addEventListener('click', () => goBack('home'));
  view.querySelector('#guest').addEventListener('click', () => navigate('home'));
  view.querySelector('#sendCode').addEventListener('click', async () => {
    const email = view.querySelector('#email').value.trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      toast('সঠিক ইমেইল দিন', 'bad');
      return;
    }
    try {
      await signInWithEmail(email);
      view.querySelector('#codeBox').hidden = false;
      view.querySelector('#code').focus();
      toast('ইমেইলে কোড পাঠানো হয়েছে', 'good');
    } catch (err) {
      toast(err.message, 'bad');
    }
  });
  view.querySelector('#verify').addEventListener('click', async () => {
    const email = view.querySelector('#email').value.trim();
    const token = view.querySelector('#code').value.trim();
    if (!token) return toast('কোড দিন', 'bad');
    try {
      const session = await verifyEmailCode(email, token);
      setState({ user: session?.user || null });
      toast('সাইন ইন সফল', 'good');
      navigate('profile');
    } catch (err) {
      toast(err.message, 'bad');
    }
  });
  view.querySelector('#passwordSignIn').addEventListener('click', async () => {
    const email = view.querySelector('#email').value.trim();
    const password = view.querySelector('#password').value;
    if (!email || password.length < 6) return toast('ইমেইল ও ৬+ অক্ষরের পাসওয়ার্ড দিন', 'bad');
    try {
      const session = await signInWithPassword(email, password);
      setState({ user: session?.user || null });
      toast('সাইন ইন সফল', 'good');
      navigate('profile');
    } catch (err) {
      toast(err.message, 'bad');
    }
  });
}
