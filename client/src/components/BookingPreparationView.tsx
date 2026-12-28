import React, { useState } from 'react';
import { Launch, Security, CheckCircle } from '@mui/icons-material';
import {
  Alert,
  Button,
  Card,
  CardContent,
  Checkbox,
  FormControlLabel,
  Grid2 as Grid,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { BookingProfile, TTDServiceItem } from '../types/domain';
import { TTDAccountItem } from './TTDAccountsView';

interface Props {
  services: TTDServiceItem[];
  accounts: TTDAccountItem[];
  defaultProfile?: BookingProfile | null;
  onStartGuidedBooking: (params: {
    ttdAccountId?: string;
    serviceId: string;
    serviceName: string;
    officialUrl: string;
    preferredDate: string;
    pilgrimCount: number;
  }) => void;
}

export const BookingPreparationView: React.FC<Props> = ({
  services,
  accounts,
  defaultProfile,
  onStartGuidedBooking,
}) => {
  const [selectedAccountId, setSelectedAccountId] = useState(accounts[0]?.id || '');
  const [serviceId, setServiceId] = useState('sed-300');
  const [preferredDate, setPreferredDate] = useState(defaultProfile?.preferredDates?.[0] || '2027-02-15');
  const [pilgrimCount, setPilgrimCount] = useState(defaultProfile?.pilgrimCount ?? 2);
  const [approved, setApproved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedService = services.find((s) => s.id === serviceId) || services[0];
  const selectedAccount = accounts.find((a) => a.id === selectedAccountId) || accounts[0];

  const handlePrepare = () => {
    if (accounts.length > 1 && !selectedAccountId) {
      setError('Please select which personal TTD account (Primary or Secondary) to prepare for.');
      return;
    }
    if (!preferredDate || !/^\d{4}-\d{2}-\d{2}$/.test(preferredDate)) {
      setError('Please enter a valid preferred date in YYYY-MM-DD format.');
      return;
    }
    if (pilgrimCount < 1 || pilgrimCount > 10) {
      setError('Pilgrim count must be between 1 and 10.');
      return;
    }
    if (!approved) {
      setError('Please confirm that you will perform login, CAPTCHA/OTP, and payment directly on TTD.');
      return;
    }
    setError(null);
    onStartGuidedBooking({
      ttdAccountId: selectedAccount?.id || undefined,
      serviceId: selectedService?.id || serviceId,
      serviceName: selectedService?.name || 'TTD Service',
      officialUrl: selectedService?.officialUrl || 'https://ttdevasthanams.ap.gov.in/',
      preferredDate,
      pilgrimCount,
    });
  };

  return (
    <Grid container spacing={3}>
      <Grid size={{ xs: 12, md: 7 }}>
        <Card>
          <CardContent sx={{ p: 3 }}>
            <Typography variant="h6" gutterBottom>
              Booking Preparation Workspace
            </Typography>
            <Alert severity="info" icon={<Security />} sx={{ mb: 2.5, borderRadius: 3 }}>
              Strict Compliance: You perform login (OTP/CAPTCHA) and payment directly on the official TTD portal. No
              Aadhaar, passwords, OTPs, or payment cards are stored here.
            </Alert>

            {error && (
              <Alert severity="error" sx={{ mb: 2, borderRadius: 3 }}>
                {error}
              </Alert>
            )}

            <Stack spacing={2}>
              {accounts.length > 0 && (
                <TextField
                  select
                  label="Select Personal TTD Account"
                  size="small"
                  value={selectedAccountId}
                  onChange={(e) => {
                    const acc = accounts.find((a) => a.id === e.target.value);
                    setSelectedAccountId(e.target.value);
                    if (acc) setPilgrimCount(acc.pilgrimCount);
                  }}
                >
                  {accounts.map((acc) => (
                    <MenuItem key={acc.id} value={acc.id}>
                      {acc.friendlyName} ({acc.accountRole.toUpperCase()} • {acc.gmailAddress} • {acc.maskedMobile})
                    </MenuItem>
                  ))}
                </TextField>
              )}

              <TextField
                select
                label="Select TTD Service"
                size="small"
                value={serviceId}
                onChange={(e) => setServiceId(e.target.value)}
              >
                {services.map((s) => (
                  <MenuItem key={s.id} value={s.id}>
                    {s.name}
                  </MenuItem>
                ))}
              </TextField>

              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                <TextField
                  label="Preferred Date (YYYY-MM-DD)"
                  size="small"
                  fullWidth
                  value={preferredDate}
                  onChange={(e) => setPreferredDate(e.target.value)}
                />
                <TextField
                  label="Pilgrims"
                  type="number"
                  size="small"
                  value={pilgrimCount}
                  onChange={(e) => setPilgrimCount(Number(e.target.value))}
                  inputProps={{ min: 1, max: 10 }}
                  sx={{ width: { xs: '100%', sm: 160 } }}
                />
              </Stack>

              <FormControlLabel
                control={<Checkbox checked={approved} onChange={(e) => setApproved(e.target.checked)} />}
                label="I approve launching the guided booking checklist and will complete TTD login & payment myself."
              />

              <Button variant="contained" size="large" startIcon={<Launch />} onClick={handlePrepare}>
                Open Guided Booking & Official Portal
              </Button>
            </Stack>
          </CardContent>
        </Card>
      </Grid>

      <Grid size={{ xs: 12, md: 5 }}>
        <Card sx={{ height: '100%' }}>
          <CardContent sx={{ p: 3 }}>
            <Typography variant="h6" gutterBottom>
              Preparation Summary
            </Typography>
            <Stack spacing={1.5}>
              <Typography variant="body2">
                <strong>TTD Account:</strong> {selectedAccount ? `${selectedAccount.friendlyName} (${selectedAccount.maskedMobile})` : 'Default'}
              </Typography>
              <Typography variant="body2">
                <strong>Service:</strong> {selectedService?.name || serviceId}
              </Typography>
              <Typography variant="body2">
                <strong>Preferred Date:</strong> {preferredDate}
              </Typography>
              <Typography variant="body2">
                <strong>Pilgrims:</strong> {pilgrimCount}
              </Typography>
              <Typography variant="body2">
                <strong>Reporting Location:</strong> {defaultProfile?.preferredReportingLocation || 'Tirumala / ATC'}
              </Typography>
              <Stack direction="row" spacing={1} alignItems="center" sx={{ pt: 1 }}>
                <CheckCircle color="success" fontSize="small" />
                <Typography variant="caption" color="text.secondary">
                  Independent per-account state machine ready
                </Typography>
              </Stack>
            </Stack>
          </CardContent>
        </Card>
      </Grid>
    </Grid>
  );
};
