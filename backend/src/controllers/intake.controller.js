import crypto from 'crypto';
import Lead from '../models/Lead.js';
import User from '../models/User.js';
import Client from '../models/Client.js';
import IntakeToken from '../models/IntakeToken.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { badRequest, notFoundErr } from '../utils/errors.js';
import { sendRawEmail } from '../services/emailService.js';
import { POLICY_TYPES } from './publicLead.controller.js';
import { config } from '../config/env.js';

function escHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/* ── Build the premium questionnaire email HTML ───────────── */
function buildIntakeEmailHtml({ lead, producer, questionnaire, subType, filledBy }) {
  const rows = Object.entries(questionnaire)
    .map(([key, value], idx) => {
      if (!value) return null;
      const label = key.replace(/([A-Z])/g, ' $1').replace(/^./, (s) => s.toUpperCase());
      const bg = idx % 2 === 0 ? '#F9FAFB' : '#EEF2FF';
      return `<tr style="background:${bg};">
        <td style="padding:9px 16px;font-weight:600;color:#374151;border-bottom:1px solid #E5E7EB;width:40%;">${escHtml(label)}</td>
        <td style="padding:9px 16px;color:#111827;border-bottom:1px solid #E5E7EB;">${escHtml(String(value))}</td>
      </tr>`;
    }).filter(Boolean).join('');

  const filledByBadge = filledBy === 'client'
    ? `<span style="background:#D1FAE5;color:#065F46;padding:3px 10px;border-radius:999px;font-size:11px;font-weight:700;">Filled by Client</span>`
    : `<span style="background:#EEF2FF;color:#3730A3;padding:3px 10px;border-radius:999px;font-size:11px;font-weight:700;">Filled by Producer</span>`;

  return `<!DOCTYPE html><html><head><meta charset="UTF-8"></head>
<body style="margin:0;padding:0;background:#F4F5FB;font-family:Inter,Arial,sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#F4F5FB;padding:28px 16px;">
  <tr><td align="center">
  <table width="100%" style="max-width:620px;background:#fff;border-radius:16px;overflow:hidden;border:1px solid #E5E7EB;box-shadow:0 4px 24px rgba(30,27,75,.10);" cellpadding="0" cellspacing="0">

    <!-- Header -->
    <tr><td style="background:linear-gradient(135deg,#1E1B4B 0%,#3730A3 50%,#4F46E5 100%);padding:26px 32px;">
      <table width="100%" cellpadding="0" cellspacing="0"><tr>
        <td>
          <p style="margin:0 0 2px;color:#A5B4FC;font-size:11px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;">Oracle RMS | London North</p>
          <h1 style="margin:0;color:#fff;font-size:20px;font-weight:800;">Insurance Application Received</h1>
          <p style="margin:6px 0 0;color:#C7D2FE;font-size:12px;">
            Questionnaire responses - not stored in CRM &nbsp;${filledByBadge}
          </p>
        </td>
        <td style="text-align:right;vertical-align:top;">
          <div style="background:rgba(255,255,255,.12);border-radius:10px;padding:8px 14px;display:inline-block;">
            <p style="margin:0;color:#E0E7FF;font-size:10px;font-weight:600;">Lead ID</p>
            <p style="margin:2px 0 0;color:#fff;font-size:14px;font-weight:800;font-family:monospace;">${lead.leadId}</p>
          </div>
        </td>
      </tr></table>
    </td></tr>

    <!-- Client Details -->
    <tr><td style="padding:22px 32px 0;">
      <p style="margin:0 0 10px;font-size:11px;font-weight:700;color:#6B7280;text-transform:uppercase;letter-spacing:.08em;">Client Details</p>
      <table width="100%" cellpadding="0" cellspacing="0" style="border-radius:10px;overflow:hidden;border:1px solid #E5E7EB;font-size:13px;">
        <tr style="background:#EEF2FF;"><td style="padding:9px 16px;font-weight:700;color:#374151;width:40%;border-bottom:1px solid #E5E7EB;">Name</td><td style="padding:9px 16px;color:#111827;font-weight:600;border-bottom:1px solid #E5E7EB;">${escHtml(lead.clientName)}</td></tr>
        <tr style="background:#F9FAFB;"><td style="padding:9px 16px;font-weight:700;color:#374151;border-bottom:1px solid #E5E7EB;">Phone</td><td style="padding:9px 16px;color:#111827;border-bottom:1px solid #E5E7EB;">${escHtml(lead.phone || '-')}</td></tr>
        <tr style="background:#EEF2FF;"><td style="padding:9px 16px;font-weight:700;color:#374151;border-bottom:1px solid #E5E7EB;">Email</td><td style="padding:9px 16px;color:#111827;border-bottom:1px solid #E5E7EB;">${escHtml(lead.email || '-')}</td></tr>
        <tr style="background:#F9FAFB;"><td style="padding:9px 16px;font-weight:700;color:#374151;border-bottom:1px solid #E5E7EB;">Insurance Type</td><td style="padding:9px 16px;color:#111827;font-weight:600;border-bottom:1px solid #E5E7EB;">${escHtml(lead.insuranceType || '-')}${subType ? ` <span style="color:#6366F1;font-size:12px;">- ${escHtml(subType)}</span>` : ''}</td></tr>
        <tr style="background:#EEF2FF;"><td style="padding:9px 16px;font-weight:700;color:#374151;">Producer</td><td style="padding:9px 16px;color:#111827;">${escHtml(producer.firstName)} ${escHtml(producer.lastName)}</td></tr>
      </table>
    </td></tr>

    <!-- Questionnaire -->
    <tr><td style="padding:18px 32px 0;">
      <p style="margin:0 0 10px;font-size:11px;font-weight:700;color:#6B7280;text-transform:uppercase;letter-spacing:.08em;">Questionnaire Responses</p>
      <table width="100%" cellpadding="0" cellspacing="0" style="border-radius:10px;overflow:hidden;border:1px solid #E5E7EB;font-size:13px;">
        <thead><tr style="background:#1E1B4B;">
          <th style="padding:8px 16px;text-align:left;color:#A5B4FC;font-weight:600;font-size:11px;text-transform:uppercase;letter-spacing:.08em;width:40%;">Field</th>
          <th style="padding:8px 16px;text-align:left;color:#A5B4FC;font-weight:600;font-size:11px;text-transform:uppercase;letter-spacing:.08em;">Response</th>
        </tr></thead>
        <tbody>${rows || '<tr><td colspan="2" style="padding:12px 16px;color:#9CA3AF;text-align:center;">No responses provided.</td></tr>'}</tbody>
      </table>
    </td></tr>

    <!-- Footer -->
    <tr><td style="padding:18px 32px 22px;border-top:1px solid #E5E7EB;margin-top:20px;">
      <table width="100%" cellpadding="0" cellspacing="0"><tr>
        <td style="font-size:11px;color:#9CA3AF;"><strong style="color:#6B7280;">Submitted:</strong> ${new Date().toLocaleString('en-CA')}</td>
        <td style="text-align:right;font-size:11px;color:#9CA3AF;">Oracle RMS London North | Authorised use only</td>
      </tr></table>
    </td></tr>

  </table>
  </td></tr>
</table>
</body></html>`;
}

/* ══════════════════════════════════════════════════════════════
   POST /leads/:id/intake/send
   Producer sends intake link to client
══════════════════════════════════════════════════════════════ */
export const sendIntakeLink = asyncHandler(async (req, res) => {
  const lead = await Lead.findById(req.params.id)
    .populate('assignedProducer', 'firstName lastName email')
    .populate('ownerProducerId',  'firstName lastName');

  if (!lead) throw notFoundErr('Lead not found');

  // Email can come from lead record or from request body override
  const clientEmail = (req.body?.email?.trim()) || lead.email;
  if (!clientEmail) throw badRequest('This lead has no email address. Add client email first.');

  // If email was passed in body and differs, save it to lead
  if (req.body?.email?.trim() && req.body.email.trim() !== lead.email) {
    lead.email = req.body.email.trim();
    await lead.save();
  }

  // Invalidate any existing unused token for this lead
  await IntakeToken.updateMany(
    { leadId: lead._id, used: false },
    { used: true, usedAt: new Date() }
  );

  // Generate new token
  const token    = crypto.randomBytes(32).toString('hex');
  const expiresAt= new Date(Date.now() + 48 * 60 * 60 * 1000); // 48 hours

  await IntakeToken.create({
    token,
    leadId:     lead._id,
    producerId: req.user._id,
    expiresAt,
  });

  const producer = lead.assignedProducer || lead.ownerProducerId || req.user;
  const baseUrl = config.clientUrl.split(',')[0].trim();
  const intakeUrl = `${baseUrl}/intake/${token}`;
  console.log(`[intake] intakeUrl generated: ${intakeUrl}`);

  // Send email to client
  const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"></head>
<body style="margin:0;padding:0;background:#F4F5FB;font-family:Inter,Arial,sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#F4F5FB;padding:32px 16px;">
  <tr><td align="center">
  <table width="100%" style="max-width:520px;background:#fff;border-radius:16px;overflow:hidden;border:1px solid #E5E7EB;box-shadow:0 4px 24px rgba(30,27,75,.10);" cellpadding="0" cellspacing="0">

    <tr><td style="background:linear-gradient(135deg,#1E1B4B,#4F46E5);padding:28px 32px;text-align:center;">
      <p style="margin:0 0 4px;color:#A5B4FC;font-size:11px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;">Oracle RMS | London North</p>
      <h1 style="margin:0;color:#fff;font-size:22px;font-weight:800;">Insurance Application Form</h1>
      <p style="margin:8px 0 0;color:#C7D2FE;font-size:13px;">Please complete your insurance questionnaire</p>
    </td></tr>

    <tr><td style="padding:28px 32px;text-align:center;">
      <p style="color:#374151;font-size:15px;margin:0 0 8px;">Hello <strong>${escHtml(lead.clientName)}</strong>,</p>
      <p style="color:#6B7280;font-size:13px;line-height:1.7;margin:0 0 24px;">
        Your producer <strong>${escHtml(producer?.firstName || '')} ${escHtml(producer?.lastName || '')}</strong>
        at Oracle RMS London North has sent you an insurance questionnaire for
        <strong>${escHtml(lead.insuranceType || 'your insurance')}</strong>.
        <br>Please fill it out at your earliest convenience.
      </p>

      <a href="${intakeUrl}" style="display:inline-block;background:linear-gradient(135deg,#4F46E5,#7C3AED);color:#fff;text-decoration:none;padding:14px 32px;border-radius:12px;font-size:15px;font-weight:700;letter-spacing:.02em;">
        Start Application 
      </a>

      <p style="color:#9CA3AF;font-size:12px;margin:20px 0 0;">
        This link expires in <strong>48 hours</strong> and can only be used once.<br>
        If you did not expect this email, please ignore it.
      </p>
    </td></tr>

    <tr><td style="padding:14px 32px;background:#F9FAFB;border-top:1px solid #E5E7EB;text-align:center;">
      <p style="margin:0;font-size:11px;color:#9CA3AF;">Oracle RMS London North | Private | Authorised use only</p>
    </td></tr>

  </table>
  </td></tr>
</table>
</body></html>`;

  await sendRawEmail({
    to: clientEmail,
    subject: `Insurance Application - ${lead.insuranceType || 'Oracle RMS'} | Action Required`,
    html,
  }).then(() => {
    console.log(`[intake] Intake link email sent to ${clientEmail}`);
  }).catch((err) => {
    console.error(`[intake] FAILED to send intake link to ${clientEmail}:`, err.message);
    throw err; // re-throw so frontend shows real error
  });

  res.json({
    message: `Intake form sent to ${clientEmail}`,
    expiresAt,
    intakeUrl: isDev ? intakeUrl : undefined,
  });
});

/* ══════════════════════════════════════════════════════════════
   GET /intake/:token (PUBLIC - no auth)
   Client opens the link - verify token, return lead info + questions
══════════════════════════════════════════════════════════════ */
export const verifyIntakeToken = asyncHandler(async (req, res) => {
  const record = await IntakeToken.findOne({ token: req.params.token })
    .populate('leadId')
    .populate('producerId', 'firstName lastName email');

  if (!record)                      throw badRequest('This link is invalid.');
  if (record.used)                  throw badRequest('This link has already been used.');
  if (record.expiresAt < new Date()) throw badRequest('This link has expired. Please ask your producer to resend it.');

  const lead = record.leadId;

  // Get questions for this insurance type
  const cfg = POLICY_TYPES[lead.insuranceType] || null;

  res.json({
    valid: true,
    lead: {
      clientName:    lead.clientName,
      contactPerson: lead.contactPerson || '',
      contactPersonLastName: lead.contactPersonLastName || '',
      email:         lead.email,
      phone:         lead.phone,
      insuranceType: lead.insuranceType,
      subType:       lead.subType || '',
      street:        lead.street  || '',
      city:          lead.city    || '',
      province:      lead.province || '',
      postalCode:    lead.postalCode || '',
      leadId:        lead.leadId,
    },
    producer: {
      firstName: record.producerId.firstName,
      lastName:  record.producerId.lastName,
    },
    policyType: cfg ? {
      type:      lead.insuranceType,
      subtypes:  cfg.subtypes,
      questions: cfg.questions,
    } : null,
    expiresAt: record.expiresAt,
  });
});

/* ══════════════════════════════════════════════════════════════
   POST /intake/:token/submit (PUBLIC - no auth)
   Client submits the form
══════════════════════════════════════════════════════════════ */
export const submitIntakeForm = asyncHandler(async (req, res) => {
  const record = await IntakeToken.findOne({ token: req.params.token })
    .populate('producerId', 'firstName lastName email');

  if (!record)                      throw badRequest('This link is invalid.');
  if (record.used)                  throw badRequest('This form has already been submitted. Please contact your producer for a new link.');
  if (record.expiresAt < new Date()) throw badRequest('This link has expired. Please ask your producer to resend it.');

  const { clientDetails = {}, questionnaire = {}, subType = '' } = req.body;

  // Load lead
  const lead = await Lead.findById(record.leadId);
  if (!lead) throw badRequest('Lead not found.');

  // ── Save client details to DB ────────────────────────────────
  const updates = {};
  if (clientDetails.phone)      { updates.phone = clientDetails.phone; lead.phone = clientDetails.phone; }
  if (clientDetails.email)      { updates.email = clientDetails.email; lead.email = clientDetails.email; }
  if (clientDetails.address)    { updates.address = clientDetails.address; }
  if (clientDetails.street)     { lead.street = clientDetails.street; }
  if (clientDetails.city)       { lead.city = clientDetails.city; }
  if (clientDetails.province)   { lead.province = clientDetails.province; }
  if (clientDetails.postalCode) { lead.postalCode = clientDetails.postalCode; }

  // Update lead status to Info Gathered if still New
  if (lead.leadStatus === 'New') lead.leadStatus = 'Info Gathered';

  lead.activities.push({
    type:      'updated',
    note:      'Client completed intake questionnaire online',
    createdBy: record.producerId._id,
    createdAt: new Date(),
  });

  await lead.save();

  // Also update linked client if exists
  if (lead.clientId && Object.keys(updates).length > 0) {
    const clientUpdates = {};
    if (clientDetails.phone)      clientUpdates.phone      = clientDetails.phone;
    if (clientDetails.email)      clientUpdates.email      = clientDetails.email;
    if (clientDetails.street)     clientUpdates.street     = clientDetails.street;
    if (clientDetails.city)       clientUpdates.city       = clientDetails.city;
    if (clientDetails.province)   clientUpdates.province   = clientDetails.province;
    if (clientDetails.postalCode) clientUpdates.postalCode = clientDetails.postalCode;
    if (Object.keys(clientUpdates).length > 0) {
      await Client.findByIdAndUpdate(lead.clientId, clientUpdates);
    }
  }

  // ── Mark token as used ────────────────────────────────────────
  record.used   = true;
  record.usedAt = new Date();
  await record.save();

  // ── Build recipients ──────────────────────────────────────────
  const toAddresses = new Set();

  // 1. Assigned producer from populated record
  console.log('[intake] producerId populated:', JSON.stringify(record.producerId));
  if (record.producerId?.email) {
    toAddresses.add(record.producerId.email);
  } else {
    // Fallback: load producer email from lead's assignedProducer
    console.warn('[intake] producerId.email missing - trying lead.assignedProducer');
    if (lead.assignedProducer) {
      const producerFallback = await (await import('../models/User.js')).default
        .findById(lead.assignedProducer).select('email').lean();
      if (producerFallback?.email) toAddresses.add(producerFallback.email);
    }
  }

  // 2. Dedicated intake inbox from env (INTAKE_INBOX_EMAIL)
  const intakeInbox = process.env.INTAKE_INBOX_EMAIL || '';
  if (intakeInbox && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(intakeInbox)) {
    toAddresses.add(intakeInbox);
  }

  const toList = [...toAddresses];
  console.log('[intake] Questionnaire email recipients:', toList);

  if (toList.length > 0) {
    const html = buildIntakeEmailHtml({
      lead,
      producer:    record.producerId,
      questionnaire,
      subType,
      filledBy:    'client',
    });

    // Send to each recipient individually to avoid Resend array restrictions
    for (const recipient of toList) {
      try {
        await sendRawEmail({
          to:      recipient,
          subject: `Client Application - ${lead.clientName} (${lead.insuranceType}) | ${lead.leadId}`,
          html,
        });
        console.log(`[intake] Questionnaire email sent to ${recipient}`);
      } catch (err) {
        console.error(`[intake] Questionnaire email FAILED for ${recipient}:`, err.message);
      }
    }
  }

  // ── Thank-you email to client ──────────────────────────────
  // Use updated email (client may have corrected it in step 0)
  const clientEmail = clientDetails.email?.trim() || lead.email;
  if (clientEmail) {
    const producerName = record.producerId
      ? `${record.producerId.firstName} ${record.producerId.lastName}`
      : 'your producer';
    try {
      await sendRawEmail({
        to:      clientEmail,
        subject: `Thank You - Your Insurance Application Has Been Received`,
        html: buildClientThankYouHtml({ clientName: lead.clientName, producerName }),
      });
    } catch (err) {
      console.error('[intake] Thank-you email to client FAILED:', err.message);
    }
  } else {
    console.warn('[intake] Skipping thank-you email - no client email on lead', lead.leadId);
  }

  res.json({
    message: 'Thank you! Your application has been submitted successfully. Your producer will be in touch shortly.',
  });
});

/* ══════════════════════════════════════════════════════════════
   POST /leads/:id/intake/self-submit  (AUTHENTICATED)
   Producer fills the questionnaire themselves from Lead Profile
══════════════════════════════════════════════════════════════ */
export const selfSubmitIntake = asyncHandler(async (req, res) => {
  const lead = await Lead.findById(req.params.id)
    .populate('assignedProducer', 'firstName lastName email')
    .populate('ownerProducerId',  'firstName lastName email');

  if (!lead) throw notFoundErr('Lead not found');

  const { questionnaire = {}, subType = '', additionalRecipients = [] } = req.body;

  if (!Object.keys(questionnaire).length) throw badRequest('No questionnaire data provided.');

  const producer = lead.assignedProducer || lead.ownerProducerId || req.user;

  // Build recipients — start with producer + current user, then merge frontend selections
  const toAddresses = new Set();
  if (producer?.email)                                        toAddresses.add(producer.email);
  if (req.user.email && req.user.email !== producer?.email)  toAddresses.add(req.user.email);

  // Add any recipients explicitly selected on the frontend
  if (Array.isArray(additionalRecipients)) {
    additionalRecipients.forEach((e) => {
      if (e && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) toAddresses.add(e);
    });
  }

  const intakeInbox = process.env.INTAKE_INBOX_EMAIL || '';
  if (intakeInbox && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(intakeInbox)) {
    toAddresses.add(intakeInbox);
  }

  const toList = [...toAddresses];
  if (!toList.length) throw badRequest('No recipients configured. Set INTAKE_INBOX_EMAIL in environment.');

  const html = buildIntakeEmailHtml({
    lead,
    producer,
    questionnaire,
    subType,
    filledBy: 'producer',
  });

  // Send to each recipient individually
  for (const recipient of toList) {
    try {
      await sendRawEmail({
        to:      recipient,
        subject: `Insurance Application - ${lead.clientName} (${lead.insuranceType}) | ${lead.leadId}`,
        html,
      });
      console.log(`[intake] Self-submit questionnaire sent to ${recipient}`);
    } catch (err) {
      console.error(`[intake] Self-submit email FAILED for ${recipient}:`, err.message);
    }
  }

  // ── Thank-you email to client ──────────────────────────────
  if (lead.email) {
    await sendRawEmail({
      to:      lead.email,
      subject: `Thank You - Your Insurance Application Has Been Received`,
      html: buildClientThankYouHtml({
        clientName:   lead.clientName,
        producerName: `${producer.firstName} ${producer.lastName}`,
      }),
    }).catch((err) => console.warn('[intake] Self-submit thank-you failed:', err.message));
  }

  // Log activity
  lead.activities.push({
    type:      'updated',
    note:      `Questionnaire filled by producer for ${lead.insuranceType}${subType ? ` / ${subType}` : ''}`,
    createdBy: req.user._id,
    createdAt: new Date(),
  });
  await lead.save();

  res.json({
    message: 'Questionnaire submitted and email sent.',
    sentTo:  toList,
  });
});

/* ══════════════════════════════════════════════════════════════
   GET /leads/:id/intake/status  (AUTHENTICATED)
   Check if there's an active pending token for this lead
══════════════════════════════════════════════════════════════ */
export const getIntakeStatus = asyncHandler(async (req, res) => {
  const active = await IntakeToken.findOne({
    leadId:    req.params.id,
    used:      false,
    expiresAt: { $gt: new Date() },
  }).sort({ createdAt: -1 });

  res.json({
    hasPendingLink: !!active,
    expiresAt:      active?.expiresAt || null,
  });
});

const isDev = process.env.NODE_ENV !== 'production';

/* ── Client thank-you email HTML (intake) ─────────────────── */
function buildClientThankYouHtml({ clientName, producerName }) {
  return `<!DOCTYPE html><html><head><meta charset="UTF-8"></head>
<body style="margin:0;padding:0;background:#F4F5FB;font-family:Inter,Arial,sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#F4F5FB;padding:32px 16px;">
  <tr><td align="center">
  <table width="100%" style="max-width:520px;background:#fff;border-radius:16px;overflow:hidden;border:1px solid #E5E7EB;box-shadow:0 4px 24px rgba(30,27,75,.10);" cellpadding="0" cellspacing="0">
    <tr><td style="background:linear-gradient(135deg,#1E1B4B,#4F46E5);padding:28px 32px;text-align:center;">
      <p style="margin:0 0 4px;color:#A5B4FC;font-size:11px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;">Oracle RMS | London North</p>
      <h1 style="margin:0;color:#fff;font-size:22px;font-weight:800;">Application Received</h1>
      <p style="margin:8px 0 0;color:#C7D2FE;font-size:13px;">Thank you for choosing Oracle RMS</p>
    </td></tr>
    <tr><td style="padding:28px 32px;text-align:center;">
      <p style="color:#374151;font-size:15px;margin:0 0 12px;">Hello <strong>${String(clientName).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')}</strong>,</p>
      <p style="color:#6B7280;font-size:14px;line-height:1.75;margin:0 0 20px;">
        Thank you for your time. We will bind your policy soon.
      </p>
      <p style="color:#6B7280;font-size:13px;line-height:1.6;margin:0 0 20px;">
        Your producer <strong>${String(producerName).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')}</strong> at Oracle RMS London North
        will review your application and be in touch with you shortly.
      </p>
    </td></tr>
    <tr><td style="padding:14px 32px;background:#F9FAFB;border-top:1px solid #E5E7EB;text-align:center;">
      <p style="margin:0;font-size:11px;color:#9CA3AF;">Oracle RMS London North | Private | Authorised use only</p>
    </td></tr>
  </table>
  </td></tr>
</table>
</body></html>`;
}
