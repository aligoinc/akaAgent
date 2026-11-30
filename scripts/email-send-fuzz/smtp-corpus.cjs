'use strict'
/**
 * Bộ mẫu trả lời SMTP cho bộ thử ngẫu nhiên. Câu Gmail lấy từ lỗi thật của chiến dịch email_send trên production
 * (đọc chỉ đọc 30/11/2026, đã bỏ mã theo dõi), phần còn lại là câu công khai của Gmail / Outlook / Yahoo / Zoho / Lark.
 * Nhiều dòng thì nối bằng \r\n như máy chủ thật.
 */
const ml = (...lines) => lines.join('\r\n')

const GMAIL_DAILY = ml('550-5.4.5 Daily user sending limit exceeded. For more information on Gmail',
  '550-5.4.5 sending limits go to', '550 5.4.5  https://support.google.com/a/answer/166852 a92af1059eb24-1 - gsmtp')
const GMAIL_DAILY_WS = ml('550-5.4.5 Daily user sending quota exceeded. For more information on Google Workspace',
  '550 5.4.5 sending limits https://support.google.com/a/answer/166852 - gsmtp')
const OUTLOOK_QUOTA = '554 5.2.0 STOREDRV.Submission.Exception:SubmissionQuotaExceededException; Failed to process message due to a permanent exception with message Cannot submit message.'
const RATE_421 = ml('421-4.7.0 Try again later, closing connection. This usually indicates a Denial of Service',
  '421 4.7.0 (DoS) for SMTP relay or an unusual rate of SMTP requests. - gsmtp')
const UNSOLICITED_421 = ml('421-4.7.28 Gmail has detected an unusual rate of unsolicited mail originating from your',
  '421 4.7.28 IP address. To protect our users from spam, mail sent from your IP address has been temporarily rate limited. - gsmtp')

// SendGrid (twilio.com/docs/sendgrid/for-developers/sending-email/smtp-errors-and-troubleshooting, đọc 30/11/2026).
const SG_IDENTITY = '550 The from address does not match a verified Sender Identity. Mail cannot be sent until this error is resolved. Visit https://sendgrid.com/docs/for-developers/sending-email/sender-identity/ to see the Sender Identity requirements'
const SG_NOT_AUTHORIZED = '403 You are not authorized to send from that email address'
const SG_CREDITS = '451 Authentication failed: Maximum credits exceeded'
const SG_THROTTLED = '452 Too many recipients received this hour (throttled)'
const SG_BLOCKED = '550 You are temporarily blocked from sending emails due to repeated bad requests.'
const SG_UNAUTH = '550 Unauthenticated senders not allowed'
const SG_BAD_LOGIN = '535 Authentication failed: Bad username / password'

const GREETING = [
  '421 4.3.2 Service not available, closing transmission channel',
  '554 5.7.1 Service unavailable; Client host [127.0.0.1] blocked using zen.spamhaus.org',
  '553 5.7.1 [BL21] Connections will not be accepted from 127.0.0.1',
  '220 fake.local ESMTP ready'
]
const EHLO = ['421 4.7.0 Try again later, closing connection', '500 5.5.1 Unrecognized command', '501 5.5.4 Empty HELO/EHLO argument not allowed']
const STARTTLS = ['454 4.7.0 TLS not available due to temporary reason', '501 5.5.1 Syntax error', '220 2.0.0 Ready to start TLS']
const AUTH = [
  ml('534-5.7.9 Please log in with your web browser and then try again. For more', '534-5.7.9 information, go to',
    '534 5.7.9  https://support.google.com/mail/?p=WebLoginRequired 5a478bee46e88-2 - gsmtp'),
  ml('534-5.7.14 <https://accounts.google.com/signin/continue?sarp=1&scc=1&plt=AKgnsbv', '534-5.7.14 Please log in via your web browser and then try again.',
    '534 5.7.14  https://support.google.com/mail/answer/78754 98e67ed59e1d1-3 - gsmtp'),
  ml('535-5.7.8 Username and Password not accepted. For more information, go to', '535 5.7.8  https://support.google.com/mail/?p=BadCredentials - gsmtp'),
  '534 5.7.9 Application-specific password required.',
  '535 5.7.3 Authentication unsuccessful [SN4PR0601CA0005.namprd06.prod.outlook.com]',
  '454 4.7.0 Too many login attempts, please try again later. - gsmtp',
  '454 4.7.0 Cannot authenticate due to a temporary system problem. Try again later.',
  '530 5.7.57 Client not authenticated to send mail',
  GMAIL_DAILY,
  SG_CREDITS,
  SG_BAD_LOGIN,
  '451 Authentication failed: Could not authenticate'
]
const MAIL = [
  ml('530-5.7.0 Authentication Required. For more information, go to', '530 5.7.0  https://support.google.com/mail/?p=WantAuthError - gsmtp'),
  '553 5.7.1 Sender address rejected: not owned by user u@example.com',
  '555 5.5.2 Syntax error, cannot decode response. - gsmtp',
  '550 5.7.60 SMTP; Client does not have permissions to send as this sender',
  '554 5.1.8 Email Outgoing Blocked.',
  '550 5.4.6 Unusual sending activity detected. Please try after sometime.',
  '451 4.3.0 Mail server temporarily rejected message.',
  '421 4.7.0 Temporary System Problem.  Try again later (10). - gsmtp',
  RATE_421,
  GMAIL_DAILY,
  OUTLOOK_QUOTA,
  SG_IDENTITY,
  SG_NOT_AUTHORIZED,
  SG_UNAUTH,
  SG_BLOCKED,
  '450 too frequent connects from 127.0.0.1, please try again later.'
]
const RCPT = [
  ml('550-5.1.1 The email account that you tried to reach does not exist. Please try', '550-5.1.1 double-checking the recipient\'s email address for typos or',
    '550 5.1.1  https://support.google.com/mail/?p=NoSuchUser 41be03b00d2f7-4 - gsmtp'),
  '550 5.1.1 <khach@example.com>: Recipient address rejected: User unknown in virtual mailbox table',
  '553 5.1.2 We weren\'t able to find the recipient domain. Please check for any spelling errors. - gsmtp',
  '552 5.2.2 The recipient\'s inbox is out of storage space. - gsmtp',
  '450 4.2.1 The user you are trying to contact is receiving mail too quickly. - gsmtp',
  '452 4.5.3 Your message has too many recipients. - gsmtp',
  '451 4.7.1 Greylisted, please try again in 300 seconds',
  '550 5.7.1 Relaying denied',
  GMAIL_DAILY_WS,
  SG_THROTTLED,
  SG_BLOCKED,
  '421 Message from (127.0.0.1) temporarily deferred'
]
const DATA = [
  '354 Go ahead',
  GMAIL_DAILY,
  '554 5.5.1 Error: no valid recipients',
  '451 4.3.0 Error: queue file write error',
  '421 4.7.0 Temporary System Problem. Try again later.'
]
const DATA_END = [
  GMAIL_DAILY,
  GMAIL_DAILY_WS,
  OUTLOOK_QUOTA,
  ml('552-5.7.0 This message was blocked because its content presents a potential', '552 5.7.0 security issue. - gsmtp'),
  ml('550-5.7.1 [127.0.0.1] Our system has detected that this message is likely', '550 5.7.1 unsolicited mail. - gsmtp'),
  ml('550-5.7.26 This mail has been blocked because the sender is unauthenticated.', '550 5.7.26 Gmail requires all senders to authenticate - gsmtp'),
  '552 5.3.4 Message size exceeds fixed limit',
  '554 5.7.9 Message not accepted for policy reasons.',
  UNSOLICITED_421,
  RATE_421,
  '451 4.4.2 Timeout waiting for data from client.',
  SG_IDENTITY,
  SG_NOT_AUTHORIZED,
  '554 ERROR: Mail refused',
  '451 Temporary local problem - please try later',
  '250 2.0.0 OK  1701234567 a1-2 - gsmtp'
]

function forStage(stage) {
  if (stage === 'greeting') return GREETING
  if (stage === 'ehlo' || stage === 'ehlo2' || stage === 'helo') return EHLO
  if (stage === 'starttls') return STARTTLS
  if (stage === 'auth') return AUTH
  if (stage === 'mail') return MAIL
  if (stage.startsWith('rcpt')) return RCPT
  if (stage === 'data') return DATA
  return DATA_END
}

module.exports = { forStage, GMAIL_DAILY, OUTLOOK_QUOTA, SG_IDENTITY, SG_NOT_AUTHORIZED, SG_CREDITS, SG_THROTTLED, SG_BLOCKED, SG_UNAUTH, SG_BAD_LOGIN }
