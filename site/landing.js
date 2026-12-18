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

async function initLandingPage() {
  try {
    const status = await fetchAuthStatus();

    // A fresh installation has no admin yet: the setup form lives on the login page.
    if (status.setupRequired) return window.location.replace('/login.html');
    // Signed in: the server serves the app at /.
    if (status.authenticated) return window.location.replace('/');

    if (status.demoEnabled) {
      $('demo-container').classList.remove('d-none');
      startDemoTimer();
    }
  } catch (error) {
    console.error('Auth status check failed:', error);
  }
}

// Contact form handling
const contactForm = $('contactForm');
contactForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  
  // Remove existing invalid classes
  contactForm.querySelectorAll('.is-invalid').forEach(el => el.classList.remove('is-invalid'));
  
  const submitBtn = contactForm.querySelector('button[type="submit"]');
  const originalBtnText = submitBtn.innerHTML;
  submitBtn.disabled = true;
  submitBtn.innerHTML = '<i class="fas fa-spinner fa-spin me-2"></i>Sending...';
  
  // Collect form data
  const formData = new FormData(contactForm);
  const data = {
    name: formData.get('name'),
    email: formData.get('email'),
    phone: formData.get('phone') || '',
    farmSize: formData.get('farm-size') || '',
    interests: [...formData.getAll('interest')],
    message: formData.get('message') || '',
    // Honeypot
    website: formData.get('website') || ''
  };

  // Add timeout (10 seconds)
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 10000);
  
  try {
    const res = await fetch('/api/contact', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
      signal: controller.signal,
    });
    
    clearTimeout(timeoutId);
    
    let result;
    try {
      result = await res.json();
    } catch {
      result = { success: false, error: 'Invalid server response', code: 'INVALID_RESPONSE' };
    }
    
    if (res.ok && result.success) {
      // Show success message
      showAlert('success', result.message);
      contactForm.reset();
    } else {
      // Handle specific error codes
      let message = result.error || 'Submission failed. Please try again.';
      if (result.code === 'RATE_LIMITED') {
        message = `Too many requests. Please wait ${Math.ceil((result.retryAfter || 3600) / 60)} minutes.`;
      } else if (result.code === 'VALIDATION_ERROR' && result.field) {
        // Highlight specific field
        let fieldEl;
        if (result.field === 'farmSize') {
          fieldEl = contactForm.querySelector('[name="farm-size"]');
        } else if (result.field === 'name') {
          fieldEl = contactForm.querySelector('[name="name"]');
        } else if (result.field === 'email') {
          fieldEl = contactForm.querySelector('[name="email"]');
        } else if (result.field === 'phone') {
          fieldEl = contactForm.querySelector('[name="phone"]');
        } else if (result.field === 'message') {
          fieldEl = contactForm.querySelector('[name="message"]');
        }
        
        if (fieldEl) {
          fieldEl.classList.add('is-invalid');
          fieldEl.focus();
        }
      }
      showAlert('danger', message);
    }
  } catch (err) {
    clearTimeout(timeoutId);
    if (err.name === 'AbortError') {
      showAlert('danger', 'Request timed out. Please try again.');
    } else {
      console.error('Contact submission error:', err);
      showAlert('danger', 'Network error. Please check your connection and try again.');
    }
  } finally {
    submitBtn.disabled = false;
    submitBtn.innerHTML = originalBtnText;
  }
});

function showAlert(type, message) {
  // Remove existing alerts
  const existing = contactForm.querySelector('.alert');
  if (existing) existing.remove();
  
  const alert = document.createElement('div');
  alert.className = `alert alert-${type} alert-dismissible fade show mt-3`;
  alert.role = 'alert';
  alert.innerHTML = `${message}<button type="button" class="btn-close" data-bs-dismiss="alert"></button>`;
  contactForm.prepend(alert);
}

// Public stats for the landing page (moved out of an inline script so the
// Content-Security-Policy does not need 'unsafe-inline' for scripts).
async function loadPublicStats() {
  try {
    const res = await fetch('/api/public/stats');
    if (!res.ok) throw new Error(`Stats request failed (${res.status})`);
    const d = await res.json();
    $('stat-farms').textContent = d.farms.toLocaleString() + '+';
    $('stat-cattle').textContent = d.cattle.toLocaleString() + '+';
    if (d.uptime) $('stat-uptime').textContent = d.uptime + '%';
  } catch (error) {
    console.error('Public stats fetch failed:', error);
    $('stat-farms').textContent = '—';
    $('stat-cattle').textContent = '—';
    $('stat-uptime').textContent = '—';
  }
}

// Footer copyright year (moved out of an inline script for the same reason).
function setCopyrightYear() {
  const el = $('copyright-year');
  if (el) el.textContent = new Date().getFullYear();
}

initLandingPage();
loadPublicStats();
setCopyrightYear();
