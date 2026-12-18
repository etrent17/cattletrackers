// Express-validator rules for POST /api/contact. Kept in their own module so the unit
// tests (test/unit/contact-validation.test.js) can run the chain without loading the
// database; routes/contact.js mounts them on the endpoint.
const { body } = require('express-validator');

const contactValidation = [
  body('name')
    // A missing name fails isString() first, so it gets the same message as an empty one.
    .isString().withMessage('Name is required (max 100 chars)')
    .trim()
    .isLength({ min: 1, max: 100 })
    .withMessage('Name is required (max 100 chars)')
    .escape(), // Sanitize HTML entities

  body('email')
    .isString().trim()
    .isEmail().normalizeEmail()
    .withMessage('Valid email is required'),

  body('phone')
    .optional({ nullable: true })
    .isString().trim()
    .matches(/^[\d\s\-+()]{7,30}$/)
    .withMessage('Invalid phone format (7-30 chars: digits, spaces, +, -, parentheses)')
    .isLength({ max: 30 }),

  body('farmSize')
    .optional({ nullable: true })
    .isIn(['small', 'medium', 'large', 'very-large'])
    .withMessage('Invalid farm size'),

  body('interests')
    .optional({ nullable: true })
    .isArray({ max: 4 })
    .withMessage('Maximum 4 interests allowed'),

  body('interests.*')
    .optional()
    .isIn(['calving', 'breeding', 'health', 'reports'])
    .withMessage('Invalid interest'),

  body('message')
    .optional({ nullable: true })
    .isString().trim()
    .isLength({ max: 2000 })
    .withMessage('Message max 2000 chars')
    .escape(),

  // Honeypot - must be empty
  body('website')
    .optional()
    .isString()
    .custom((val) => {
      if (val && val.length > 0) throw new Error('Spam detected');
      return true;
    }),
];

module.exports = { contactValidation };
