// Shared input rules for the auth routes. Keeping them in one place means login, setup,
// register and password change can never drift apart: a password that can be set through
// setup or registration can always be sent at login, and every route rejects the same
// oversized inputs before they reach argon2 or Postgres.
const { body } = require('express-validator');

// RFC 5321 caps a mail path at 254 characters; anything longer is abuse, not an address.
const MAX_EMAIL_LEN = 254;
// The cap on passwords the app accepts at setup/registration. Login uses the same cap so a
// legitimate user can never hold a password the login route would refuse to verify.
const MAX_PASSWORD_LEN = 128;

// The length check runs before isEmail() and before any hashing or database access, so an
// oversized value is a cheap 400 instead of CPU work in argon2 or a bloated query.
const emailRule = body('email')
  .isString().trim().toLowerCase()
  .isLength({ max: MAX_EMAIL_LEN }).withMessage('Enter a valid email')
  .isEmail().withMessage('Enter a valid email');

// Login accepts any non-empty password up to the cap. The message stays generic so the
// response does not reveal whether the account exists.
const loginPasswordRule = body('password')
  .isString()
  .isLength({ min: 1, max: MAX_PASSWORD_LEN }).withMessage('Enter your password')
  .bail();

// Setup and registration require a password of at least 10 characters. The field and the
// message are configurable because the password-change route uses a different field name
// and words the message differently.
const newPasswordRule = (field = 'password', message = 'Password must be 10 to 128 characters') =>
  body(field)
    .isString().withMessage(message).bail()
    .isLength({ min: 10, max: MAX_PASSWORD_LEN })
    .withMessage(message);

module.exports = { emailRule, loginPasswordRule, newPasswordRule, MAX_EMAIL_LEN, MAX_PASSWORD_LEN };
