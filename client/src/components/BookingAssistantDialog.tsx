import React, { useState } from 'react';
import {
  CheckCircle,
  OpenInNew,
  Security,
  Payment,
  WarningAmber,
} from '@mui/icons-material';
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  List,
  ListItem,
  ListItemIcon,
  ListItemText,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { api } from '../services/api';
import { GuidedBookingSession } from '../types/domain';

interface Props {
  open: boolean;
  session: GuidedBookingSession | null;
  onClose: () => void;
  onSessionUpdated: (session: GuidedBookingSession) => void;
  onBookingConfirmed: () => void;
}

export const BookingAssistantDialog: React.FC<Props> = ({
  open,
  session,
  onClose,
  onSessionUpdated,
  onBookingConfirmed,
}) => {
  const [bookingRef, setBookingRef] = useState('');
  const [reportingTime, setReportingTime] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  if (!session) return null;

  const handleStep = async (
    action: 'mark_auth_done' | 'mark_slot_selected' | 'approve_summary' | 'mark_payment_opened' | 'close'
  ) => {
    const updated = await api.advanceGuidedStep(session.sessionId, action);
    onSessionUpdated(updated);
  };

  const handleRecordConfirmation = async (status: 'confirmed' | 'failed') => {
    setSaving(true);
    try {
      await api.updateBooking(session.bookingRecordId, {
        bookingReference: bookingRef || null,
        reportingTime: reportingTime || session.preferredTimeSlot,
        status,
        paymentStatus: status === 'confirmed' ? 'paid' : 'failed',
        confirmationNotes: notes || (status === 'confirmed' ? 'Verified by user after TTD payment.' : 'Booking attempt did not complete.'),
      });
      await handleStep('close');
      onBookingConfirmed();
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth PaperProps={{ sx: { borderRadius: 4 } }}>
      <DialogTitle>
        <Stack direction="row" justifyContent="space-between" alignItems="center">
          <Box>
            <Typography variant="h6">Guided Booking Assistant — {session.serviceName}</Typography>
            <Typography variant="caption" color="text.secondary">
              Target Date: {session.preferredDate} • Pilgrims: {session.pilgrimCount} • Location: {session.reportingLocation}
            </Typography>
          </Box>
          <Chip
            icon={<Security fontSize="small" />}
            label={session.mode === 'playwright' ? 'Browser Assisted' : 'Guided Manual'}
            color="secondary"
            variant="outlined"
          />
        </Stack>
      </DialogTitle>

      <DialogContent dividers>
        <Alert severity="info" icon={<Security />} sx={{ mb: 2, borderRadius: 3 }}>
          TTD Compliance Guardrail: You authenticate directly with TTD (OTP/CAPTCHA are never bypassed), review the
          final summary, and retain 100% control over payment.
        </Alert>

        {session.manualReason && (
          <Alert severity="warning" icon={<WarningAmber />} sx={{ mb: 2, borderRadius: 3 }}>
            {session.manualReason}
          </Alert>
        )}

        <Stack direction="row" spacing={2} sx={{ mb: 2 }}>
          <Button
            variant="contained"
            startIcon={<OpenInNew />}
            href={session.officialUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            Open Official TTD Portal
          </Button>
          <Button variant="outlined" onClick={() => handleStep('mark_auth_done')}>
            1. I Have Logged In
          </Button>
          <Button variant="outlined" onClick={() => handleStep('mark_slot_selected')}>
            2. Slot Selected
          </Button>
          <Button variant="contained" color="secondary" onClick={() => handleStep('approve_summary')}>
            3. Approve Summary
          </Button>
        </Stack>

        <List dense sx={{ bgcolor: '#FCF8F5', borderRadius: 3, p: 1, mb: 2 }}>
          {session.checklist.map((c) => (
            <ListItem key={c.step}>
              <ListItemIcon>
                <CheckCircle color={c.completed ? 'success' : 'disabled'} />
              </ListItemIcon>
              <ListItemText primary={c.step} secondary={c.note} />
            </ListItem>
          ))}
        </List>

        <Divider sx={{ my: 2 }} />

        <Typography variant="subtitle2" fontWeight={700} sx={{ mb: 1 }}>
          Payment & Confirmation Verification
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          Never assume a ticket is confirmed merely because a payment page opened. After completing payment on TTD,
          enter your booking reference below to record confirmation.
        </Typography>

        <Stack spacing={2}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField
              fullWidth
              size="small"
              label="TTD Booking Reference / Ticket No."
              value={bookingRef}
              onChange={(e) => setBookingRef(e.target.value)}
              placeholder="e.g. TTD-SED-2027-XXXX"
            />
            <TextField
              fullWidth
              size="small"
              label="Reporting Time (IST)"
              value={reportingTime}
              onChange={(e) => setReportingTime(e.target.value)}
              placeholder={session.preferredTimeSlot}
            />
          </Stack>
          <TextField
            fullWidth
            size="small"
            label="Confirmation Notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Optional notes (e.g., e-ticket downloaded)"
          />
        </Stack>
      </DialogContent>

      <DialogActions sx={{ p: 2 }}>
        <Button onClick={() => handleStep('mark_payment_opened')} startIcon={<Payment />}>
          Payment Page Opened (Pending)
        </Button>
        <Button color="error" onClick={() => handleRecordConfirmation('failed')} disabled={saving}>
          Mark Failed
        </Button>
        <Button
          variant="contained"
          color="success"
          onClick={() => handleRecordConfirmation('confirmed')}
          disabled={saving}
        >
          Confirm Payment & Save Ticket
        </Button>
      </DialogActions>
    </Dialog>
  );
};
