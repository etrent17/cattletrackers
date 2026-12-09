# Prompt 2.3: Contact Submission Destination

## Task
Select and implement the real contact submission destination:
- An application API endpoint
- A dedicated contact service
- An approved email/webhook provider

## Dependencies
- **Prompt 2.2** (Contact Form POST /api/contact) - route structure must exist

## Context
- Current `routes/contact.js` logs and returns success (placeholder)
- Need to implement actual delivery mechanism
- Options: Email (SMTP/SendGrid), Webhook (Slack/Discord/Zapier), Ticket system, Database storage

## Files to Modify
- `routes/contact.js` (implement delivery)
- `.env.example` (add delivery configuration variables)
- `package.json` (add any new dependencies)

## Requirements

### Decision: Email Delivery via Nodemailer (Recommended)
Add nodemailer dependency and implement email sending:

```bash
npm install nodemailer
```

### Environment Variables (add to .env.example)
```env
# Contact Form Delivery
CONTACT_EMAIL_FROM=noreply@cattletrackers.com
CONTACT_EMAIL_TO=sales@cattletrackers.com
CONTACT_SMTP_HOST=smtp.example.com
CONTACT_SMTP_PORT=587
CONTACT_SMTP_USER=your-smtp-user
CONTACT_SMTP_PASS=your-smtp-password
CONTACT_SMTP_SECURE=false  # true for 465, false for 587
```

### Implementation in `routes/contact.js`
```javascript
const nodemailer = require('nodemailer');

// Create transporter (singleton)
let transporter = null;
function getTransporter() {
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: process.env.CONTACT_SMTP_HOST,
      port: Number(process.env.CONTACT_SMTP_PORT) || 587,
      secure: process.env.CONTACT_SMTP_SECURE === 'true',
      auth: {
        user: process.env.CONTACT_SMTP_USER,
        pass: process.env.CONTACT_SMTP_PASS,
      },
    });
  }
  return transporter;
}

async function sendContactEmail({ name, email, phone, farmSize, interests, message }) {
  const transporter = getTransporter();
  
  const interestLabels = {
    calving: 'Calving Management',
    breeding: 'Breeding Tracking',
    health: 'Health Records',
    reports: 'Financial Reports',
  };
  
  const interestList = interests?.map(i => interestLabels[i] || i).join(', ') || 'Not specified';
  
  const html = `
    <h2>New Contact Form Submission</h2>
    <p><strong>Name:</strong> ${name}</p>
    <p><strong>Email:</strong> ${email}</p>
    <p><strong>Phone:</strong> ${phone || 'Not provided'}</p>
    <p><strong>Farm Size:</strong> ${farmSize || 'Not specified'}</p>
    <p><strong>Interests:</strong> ${interestList}</p>
    <p><strong>Message:</strong></p>
    <p>${message || 'No message provided'}</p>
  `;
  
  await transporter.sendMail({
    from: process.env.CONTACT_EMAIL_FROM,
    to: process.env.CONTACT_EMAIL_TO,
    subject: `New Contact: ${name} - ${farmSize || 'Unknown'} farm`,
    html,
    replyTo: email,
  });
}

// In the route handler, replace console.log with:
try {
  await sendContactEmail({ name, email, phone, farmSize, interests, message });
  res.json({ success: true, message: 'Thank you for your interest! We\'ll be in touch soon.' });
} catch (err) {
  console.error('Contact email failed:', err);
  res.status(500).json({ error: 'Failed to send your message. Please try again later or email us directly.' });
}
```

### Alternative: Webhook Delivery (if preferred)
```javascript
async function sendContactWebhook(data) {
  const webhookUrl = process.env.CONTACT_WEBHOOK_URL;
  if (!webhookUrl) throw new Error('Webhook URL not configured');
  
  const res = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  
  if (!res.ok) throw new Error(`Webhook failed: ${res.status}`);
}
```

## Acceptance Criteria
- [ ] Delivery mechanism implemented (email or webhook)
- [ ] Required environment variables documented in `.env.example`
- [ ] New dependencies added to `package.json`
- [ ] Successful submission sends email/webhook
- [ ] Failed delivery returns 500 with appropriate message
- [ ] Reply-To header set to submitter's email (for email delivery)

## Verification Steps
```bash
# 1. Install dependencies
npm install

# 2. Configure test SMTP (use Ethereal Email for testing)
# https://ethereal.email/create

# 3. Set environment variables
export CONTACT_SMTP_HOST=smtp.ethereal.email
export CONTACT_SMTP_PORT=587
export CONTACT_SMTP_USER=your-ethereal-user
export CONTACT_SMTP_PASS=your-ethereal-pass
export CONTACT_EMAIL_FROM=noreply@test.com
export CONTACT_EMAIL_TO=test@test.com

# 4. Start stack
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build

# 5. Test submission
curl -X POST http://localhost/api/contact \
  -H "Host: example.com" \
  -H "Content-Type: application/json" \
  -d '{"name":"Test User","email":"test@example.com","phone":"555-1234","farmSize":"medium","interests":["breeding","health"],"message":"Interested in demo","website":""}'

# 6. Verify email received at Ethereal inbox
# 7. Test failure handling (invalid SMTP credentials)
```

## Branch
`prompt/2.3-contact-destination`

## Next Task
Prompt 2.4: Server-Side Field Validation (depends on this - validation already in 2.2, this enhances)