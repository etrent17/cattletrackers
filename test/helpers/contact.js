// Shared isolated setup for contact API tests. Patch Nodemailer's transport before
// loading the Express app so no test can send email to a real recipient.
process.env.LANDING_DOMAIN = 'example.test';
process.env.LANDING_WWW_DOMAIN = 'www.example.test';
process.env.CONTACT_SMTP_HOST = 'smtp.example.test';
process.env.CONTACT_SMTP_PORT = '587';
process.env.CONTACT_SMTP_USER = 'test-user';
process.env.CONTACT_SMTP_PASS = 'test-password';
process.env.CONTACT_EMAIL_FROM = 'Cattle Trackers <noreply@example.test>';
process.env.CONTACT_EMAIL_TO = 'sales@example.test';

const nodemailer = require('nodemailer');
const sentMessages = [];
let mailError = null;

nodemailer.createTransport = () => ({
  async sendMail(message) {
    sentMessages.push(message);
    if (mailError) throw mailError;
    return { messageId: 'test-message-id' };
  },
});

const api = require('./api');

function setMailError(error = null) {
  mailError = error;
}

function resetMailer() {
  mailError = null;
  sentMessages.length = 0;
}

module.exports = { ...api, sentMessages, setMailError, resetMailer };
