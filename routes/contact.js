const express = require('express');
const rateLimit = require('express-rate-limit');
const { body, validationResult } = require('express-validator');
const { pool } = require('../db');

const router = express.Router();

// Rate limiter for contact form (per IP)
const contactLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  limit: 10, // 10 requests per hour per IP
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many contact requests. Please try again later.' },
  // Trust proxy is set in app.js (trust proxy = 1)
});

// Validation rules
const contactValidation = [
  body('name').isString().trim().isLength({ min: 1, max: 100 }).withMessage('Name is required (max 100 chars)'),
  body('email').isString().trim().isEmail().normalizeEmail().withMessage('Valid email is required'),
  body('phone').optional({ nullable: true }).isString().trim().isLength({ max: 30 }).withMessage('Phone max 30 chars'),
  body('farmSize').optional({ nullable: true }).isIn(['small', 'medium', 'large', 'very-large']).withMessage('Invalid farm size'),
  body('interests').optional({ nullable: true }).isArray().withMessage('Interests must be an array'),
  body('interests.*').optional().isIn(['calving', 'breeding', 'health', 'reports']).withMessage('Invalid interest'),
  body('message').optional({ nullable: true }).isString().trim().isLength({ max: 2000 }).withMessage('Message max 2000 chars'),
  // Honeypot field (should be empty)
  body('website').optional().isString().custom((val) => {
    if (val && val.length > 0) throw new Error('Spam detected');
    return true;
  }),
];

// Validation error handler
function handleValidation(req, res, next) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ error: errors.array()[0].msg, field: errors.array()[0].path });
  }
  next();
}

// POST /api/contact
router.post('/', contactLimiter, contactValidation, handleValidation, async (req, res) => {
  const { name, email, phone, farmSize, interests, message } = req.body;
  
  // Get verified client IP (from Cloudflare → Caddy → Express)
  const clientIp = req.ip || req.connection.remoteAddress;
  
  try {
    // TODO: Implement actual delivery (Prompt 2.3)
    // For now, log and return success
    console.log('Contact submission:', { name, email, farmSize, interests, message, clientIp });
    
    // In production: send email, create ticket, webhook, etc.
    // await sendContactEmail({ name, email, phone, farmSize, interests, message });
    
    res.json({ 
      success: true, 
      message: 'Thank you for your interest! We\'ll be in touch soon.' 
    });
  } catch (err) {
    console.error('Contact form error:', err);
    res.status(500).json({ error: 'Failed to process your request. Please try again later.' });
  }
});

module.exports = router;
