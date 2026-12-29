import Policy from '../models/Policy.js';
import Renewal from '../models/Renewal.js';
import User from '../models/User.js';
import { REMINDER_SCHEDULE } from '../models/Renewal.js';
import { sendRawEmail } from '../services/emailService.js';
import { ids } from '../utils/idGenerator.js';

let intervalHandle = null;
let isRunning = false; // prevent concurrent runs
const POLL_INTERVAL_MS = 60 * 60 * 1000; // 1 hour

async function processRenewalReminders() {
  if (isRunning) return; // skip if previous run still active
  isRunning = true;

  try {
    const now = new Date();
    const cutoff = new Date(now.getTime() + 95 * 24 * 60 * 60 * 1000);

    const policies = await Policy.find({
      policyStatus: { $in: ['Active', 'Expiring Soon'] },
      expiryDate: { $gte: now, $lte: cutoff },
    }).populate('producerId clientId');

    for (const policy of policies) {
      try {
        // Guard: skip if active renewal (Pending or In Progress) already exists
        let renewal = await Renewal.findOne({
          originalPolicyId: policy._id,
          status: { $in: ['Pending', 'In Progress'] },
        });

        if (!renewal) {
          const reminders = REMINDER_SCHEDULE.map((days) => ({
            daysBeforeExpiry: days,
            reminderDate: new Date(policy.expiryDate.getTime() - days * 24 * 60 * 60 * 1000),
            sent: false,
            sentAt: null,
          }));
          renewal = await Renewal.create({
            renewalNumber:    ids.renewal(),
            originalPolicyId: policy._id,
            // Use ._id to safely store ObjectId even when field is populated
            clientId:         policy.clientId?._id  || policy.clientId,
            producerId:       policy.producerId?._id || policy.producerId,
            expiryDate:       policy.expiryDate,
            reminders,
            status: 'Pending',
          });
        }

        // Mark policy as "Expiring Soon" if within 30 days
        if (policy.policyStatus === 'Active') {
          const daysToExpiry = Math.ceil((policy.expiryDate - now) / (24 * 60 * 60 * 1000));
          if (daysToExpiry <= 30 && daysToExpiry > 0) {
            policy.policyStatus = 'Expiring Soon';
            await policy.save();
          }
        }

        // Send due reminders
        for (const reminder of renewal.reminders) {
          if (reminder.sent) continue;
          if (reminder.reminderDate > now) continue;

          const producer = policy.producerId;
          if (!producer?.email) continue;

          const subject = `Renewal Reminder – Policy ${policy.policyNumber || policy.policyId} expiring in ${reminder.daysBeforeExpiry} days`;
          const html = `<div style="font-family:Arial,sans-serif;padding:24px;color:#1e293b;">
            <h2>Policy Renewal Reminder</h2>
            <p>Policy <strong>${policy.policyNumber || policy.policyId}</strong> for client
            <strong>${policy.clientId?.firstName || ''} ${policy.clientId?.lastName || ''}</strong>
            will expire on <strong>${policy.expiryDate.toDateString()}</strong>.</p>
            <p>This is the <strong>${reminder.daysBeforeExpiry}-day</strong> reminder. Please contact the client to initiate renewal.</p>
            <p style="color:#64748b;font-size:12px;">Oracle RMS London North — Automated Renewal Reminder</p>
          </div>`;

          try {
            await sendRawEmail({ to: producer.email, subject, html });

            // Notify each manager individually (not as array)
            const managers = await User.find({ role: 'manager', isActive: true }).select('email');
            for (const m of managers) {
              if (m.email) {
                await sendRawEmail({ to: m.email, subject, html }).catch(() => {});
              }
            }

            reminder.sent  = true;
            reminder.sentAt = new Date();
          } catch (err) {
            console.warn(`[renewals] Reminder send failed for policy ${policy._id}: ${err.message}`);
          }
        }

        await renewal.save();
      } catch (policyErr) {
        console.error(`[renewals] Error processing policy ${policy._id}: ${policyErr.message}`);
        // Continue to next policy instead of aborting entire run
      }
    }
  } catch (err) {
    console.error('[renewals] Job run failed:', err.message);
  } finally {
    isRunning = false;
  }
}

export function startRenewalReminderJob() {
  if (intervalHandle) return;
  console.log('[renewals] Starting renewal reminder job...');
  intervalHandle = setInterval(processRenewalReminders, POLL_INTERVAL_MS);
  setTimeout(processRenewalReminders, 10000);
}

export function stopRenewalReminderJob() {
  if (intervalHandle) {
    clearInterval(intervalHandle);
    intervalHandle = null;
  }
}

export { processRenewalReminders };
