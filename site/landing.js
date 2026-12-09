// Landing page script. It lives in its own file because the content security policy
// (see app.js) does not allow inline scripts.
const $ = (id) => document.getElementById(id);

async function fetchAuthStatus() {
  const res = await fetch('/api/auth/status', { credentials: 'same-origin' });
  if (!res.ok) throw new Error(`Status request failed (${res.status})`);
  return res.json();
}

async function postDemo() {
  const res = await fetch('/api/auth/demo', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Could not start the demo');
  return data;
}

function startDemoTimer() {
  const timerElement = $('demo-timer');
  let remaining = 300; // 5 minutes in seconds

  const timerInterval = setInterval(() => {
    remaining--;
    const minutes = Math.floor(remaining / 60);
    const seconds = remaining % 60;
    timerElement.textContent = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
    if (remaining <= 0) {
      clearInterval(timerInterval);
      handleDemoExpired();
    }
  }, 1000);

  window.demoTimerId = timerInterval;
}

function handleDemoExpired() {
  $('demo-container').classList.add('d-none');
  $('demo-expired-container').classList.remove('d-none');
  $('demo-btn').innerHTML = '<i class="fas fa-redo me-2"></i>Try Demo Again';
  $('contact').scrollIntoView({ behavior: 'smooth' });
}

function setupDemoButton() {
  const btn = $('demo-btn');
  btn.addEventListener('click', async (e) => {
    e.preventDefault();
    btn.classList.add('disabled');
    try {
      const data = await postDemo();
      if (data.demoExpired) return handleDemoExpired();
      window.location.replace('/');
    } catch (err) {
      console.error(err);
      window.location.href = '/login.html'; // the sign-in page explains what went wrong
    } finally {
      btn.classList.remove('disabled');
    }
  });
}

async function initLandingPage() {
  try {
    const status = await fetchAuthStatus();

    // A fresh installation has no admin yet: the setup form lives on the login page.
    if (status.setupRequired) return window.location.replace('/login.html');
    // Signed in: the server serves the app at /.
    if (status.authenticated) return window.location.replace('/');

    if (status.demoEnabled) {
      $('demo-container').classList.remove('d-none');
      setupDemoButton();
      startDemoTimer();
    }
  } catch (error) {
    console.error('Auth status check failed:', error);
  }
}

// Contact form handling
const contactForm = $('contactForm');
contactForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const data = Object.fromEntries(new FormData(contactForm));
  // In production, this would send to your backend
  console.log('Contact form submitted:', data);
  alert("Thank you for your interest! We'll be in touch soon.");
  contactForm.reset();
});

initLandingPage();
