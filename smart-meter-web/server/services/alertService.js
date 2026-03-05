
require('dotenv').config();
const twilio = require('twilio');
const nodemailer = require('nodemailer');

const accountSid = process.env.TWILIO_ACCOUNT_SID;
const authToken = process.env.TWILIO_AUTH_TOKEN;
const twilioPhone = process.env.TWILIO_PHONE_NUMBER;

const emailUser = process.env.EMAIL_USER;
const emailPass = process.env.EMAIL_PASS;

let twilioClient;
if (accountSid && authToken) {
    twilioClient = new twilio(accountSid, authToken);
}

let mailTransporter;
if (emailUser && emailPass) {
    mailTransporter = nodemailer.createTransport({
        service: 'gmail', // Defaulting to Gmail
        auth: {
            user: emailUser,
            pass: emailPass
        }
    });
}

const checkAlerts = (deviceType, value, config) => {
    if (!config) return null;

    const { min, max, email, phone } = config;
    let alertMessage = null;

    if (min !== undefined && value < min) {
        alertMessage = `[ALERT] ${deviceType} value ${value} is below minimum threshold ${min}`;
    } else if (max !== undefined && value > max) {
        alertMessage = `[ALERT] ${deviceType} value ${value} is above maximum threshold ${max}`;
    }

    if (alertMessage) {
        console.log("---------------------------------------------------");
        console.log(alertMessage);

        // Send Email
        if (email) {
            if (mailTransporter) {
                console.log(`Sending EMAIL to ${email}...`);
                const mailOptions = {
                    from: emailUser,
                    to: email,
                    subject: `${deviceType} Alert - ${value}`,
                    text: alertMessage
                };
                mailTransporter.sendMail(mailOptions, (error, info) => {
                    if (error) console.error(`Email failed: ${error.message}`);
                    else console.log(`Email sent: ${info.response}`);
                });
            } else {
                console.log(`[Mock Email] To ${email}: ${alertMessage}`);
                console.log("Note: Set EMAIL_USER and EMAIL_PASS in .env to send real emails.");
            }
        }

        // Send SMS
        if (phone) {
            if (twilioClient) {
                console.log(`Sending SMS to ${phone}...`);
                twilioClient.messages.create({
                    body: alertMessage,
                    from: twilioPhone,
                    to: phone
                }).then(message => console.log(`SMS sent: ${message.sid}`))
                    .catch(err => console.error(`SMS failed: ${err.message}`));
            } else {
                console.log(`[Mock SMS] To ${phone}: ${alertMessage}`);
                console.log("Note: Set TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN in .env to send real SMS.");
            }
        }

        console.log("---------------------------------------------------");
        return { message: alertMessage, timestamp: new Date() };
    }

    return null;
};

module.exports = { checkAlerts };
