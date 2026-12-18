const express = require('express');
const rateLimit = require('express-rate-limit');
const { validationResult } = require('express-validator');
const { contactValidation } = require('../lib/contact-validation');
const { ipKeyGenerator } = require('express-rate-limit');
const nodemailer = require('nodemailer');

const router = express.Router();

// Rate limiter for contact form (per IP)
const contactLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  limit: 10, // 10 requests per hour per IP
  standardHeaders: true,
  legacyHeaders: false,
  // ipKeyGenerator hashes IPv6 addresses into /64 subnets so IPv6 clients
  // cannot bypass the limit by rotating addresses (required by express-rate-limit v8).
  keyGenerator: (req) => ipKeyGenerator(req.ip), // Uses trust proxy IP
  handler: (req, res) => {
    res.status(429).json({
      success: false,
      error: 'Too many contact requests. Please try again later.',
      code: 'RATE_LIMITED',
      retryAfter: 3600,
    });
  },
});

// Origin verification middleware.
// Compares the Origin's hostname (ignoring scheme and port) against the
// configured landing domains, so the form also works over plain HTTP and on
// non-default ports during local validation (Prompt 3.1: http://lvh.me:8080).
// Cross-site origins are still rejected: only pages served from our own
// landing domains can produce a matching Origin.
function verifyOrigin(req, res, next) {
  const origin = req.headers.origin;

  // Allow same-origin (no Origin header) or allowed origins
  if (!origin) return next();

  let originHost;
  try {
    originHost = new URL(origin).hostname;
  } catch {
    originHost = ''; // Unparseable Origin: treat as untrusted
  }

  const allowedHosts = [process.env.LANDING_DOMAIN, process.env.LANDING_WWW_DOMAIN]
    .filter(Boolean)
    .map((domain) => domain.toLowerCase());

  if (allowedHosts.includes(originHost.toLowerCase())) {
    return next();
  }

  return res.status(403).json({
    success: false,
    error: 'Invalid origin',
    code: 'INVALID_ORIGIN'
  });
}

// Validation error handler
function handleValidation(req, res, next) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    const err = errors.array()[0];
    const isSpam = err.msg === 'Spam detected';
    return res.status(400).json({ 
      success: false, 
      error: err.msg, 
      field: isSpam ? undefined : err.path, 
      code: isSpam ? 'SPAM_DETECTED' : 'VALIDATION_ERROR' 
    });
  }
  next();
}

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
    <h2 style="font-family: sans-serif;">New Contact Form Submission</h2>
    <p style="font-family: sans-serif;"><strong style="font-weight: bold;">Name:</strong> ${name}</p>
    <p style="font-family: sans-serif;"><strong style="font-weight: bold;">Email:</strong> ${email}</p>
    <p style="font-family: sans-serif;"><strong style="font-weight: bold;">Phone:</strong> ${phone || 'Not provided'}</p>
    <p style="font-family: sans-serif;"><strong style="font-weight: bold;">Farm Size:</strong> ${farmSize || 'Not specified'}</p>
    <p style="font-family: sans-serif;"><strong style="font-weight: bold;">Interests:</strong> ${interestList}</p>
    <p style="font-family: sans-serif;"><strong style="font-weight: bold;">Message:</strong></p>
    <p style="font-family: sans-serif;">${message || 'No message provided'}</p>
  `;
  
  await transporter.sendMail({
    from: process.env.CONTACT_EMAIL_FROM,
    to: process.env.CONTACT_EMAIL_TO,
    subject: `New Contact: ${name} - ${farmSize || 'Unknown'} farm`,
    html,
    replyTo: email,
  });
}

// POST /api/contact
router.post('/', verifyOrigin, contactLimiter, contactValidation, handleValidation, async (req, res) => {
  const { name, email, phone, farmSize, interests, message } = req.body;
  
  // Get verified client IP (from Cloudflare → Caddy → Express)
  const clientIp = req.ip || req.connection.remoteAddress;
  console.log('Contact form submission - Client IP:', clientIp, 'Headers:', req.headers['x-forwarded-for'], req.headers['cf-connecting-ip']);
  
  try {
    await sendContactEmail({ name, email, phone, farmSize, interests, message });
    
    res.json({ 
      success: true, 
      message: 'Thank you for your interest! We\'ll be in touch soon.' 
    });
  } catch (err) {
    console.error('Contact email failed:', err);
    res.status(500).json({ 
      success: false, 
      error: 'Failed to process your request. Please try again later.', 
      code: 'SERVER_ERROR' 
    });
  }
});

module.exports = router;
