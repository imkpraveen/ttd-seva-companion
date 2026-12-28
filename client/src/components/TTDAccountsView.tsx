import React, { useState } from 'react';
import { Add, Delete, Email, PhoneAndroid, Security, VerifiedUser } from '@mui/icons-material';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Checkbox,
  Chip,
  FormControlLabel,
  Grid2 as Grid,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material';

export interface TTDAccountItem {
  id: string;
  friendlyName: string;
  accountRole: 'primary' | 'secondary' | 'other';
  gmailAddress: string;
  maskedMobile: string;
  ttdAccountLabel: string;
  gmailOAuthConnected: boolean;
  consentGiven: boolean;
  preferredSevas: string[];
  preferredDarshanTypes: string[];
  pilgrimCount: number;
}

interface Props {
  accounts: TTDAccountItem[];
  onSaveAccount: (payload: {
    friendlyName: string;
    accountRole: 'primary' | 'secondary' | 'other';
    gmailAddress: string;
    mobileNumber: string;
    gmailOAuthConnected: boolean;
    consentGiven: boolean;
    preferredSevas: string[];
    preferredDarshanTypes: string[];
    pilgrimCount: number;
  }) => Promise<void>;
  onDeleteAccount: (id: string) => Promise<void>;
  onPrepareForAccount: (account: TTDAccountItem) => void;
}

export const TTDAccountsView: React.FC<Props> = ({
  accounts,
  onSaveAccount,
  onDeleteAccount,
  onPrepareForAccount,
}) => {
  const [friendlyName, setFriendlyName] = useState('Primary TTD Account');
  const [accountRole, setAccountRole] = useState<'primary' | 'secondary' | 'other'>('primary');
  const [gmailAddress, setGmailAddress] = useState('');
  const [mobileNumber, setMobileNumber] = useState('');
  const [pilgrimCount, setPilgrimCount] = useState(2);
  const [preferredSevas, setPreferredSevas] = useState<string[]>(['Suprabhatam']);
  const [gmailOAuthConnected, setGmailOAuthConnected] = useState(false);
  const [consentGiven, setConsentGiven] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async () => {
    if (!friendlyName.trim() || !gmailAddress.trim() || !mobileNumber.trim()) {
      setError('Friendly name, Gmail address, and mobile number are required.');
      return;
    }
    if (!consentGiven) {
      setError('Explicit consent is required.');
      return;
    }
    setError(null);
    await onSaveAccount({
      friendlyName: friendlyName.trim(),
      accountRole,
      gmailAddress: gmailAddress.trim(),
      mobileNumber: mobileNumber.trim(),
      gmailOAuthConnected,
      consentGiven,
      preferredSevas,
      preferredDarshanTypes: ['₹300 Special Entry Darshan'],
      pilgrimCount,
    });
    setGmailAddress('');
    setMobileNumber('');
  };

  return (
    <Grid container spacing={3}>
      <Grid size={{ xs: 12, md: 6 }}>
        <Card>
          <CardContent sx={{ p: 3 }}>
            <Typography variant="h6" gutterBottom>
              Add Personal TTD Account
            </Typography>
            <Alert severity="info" icon={<Security />} sx={{ mb: 2, borderRadius: 3 }}>
              Single-owner isolation: Mobile numbers are masked, Gmail uses read-only OAuth scope (`gmail.readonly`),
              and Aadhaar, passwords, OTPs, and payment cards are never stored.
            </Alert>
            {error && (
              <Alert severity="error" sx={{ mb: 2, borderRadius: 3 }}>
                {error}
              </Alert>
            )}
            <Stack spacing={2}>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                <TextField
                  label="Friendly Account Name"
                  size="small"
                  fullWidth
                  value={friendlyName}
                  onChange={(e) => setFriendlyName(e.target.value)}
                />
                <TextField
                  select
                  label="Role"
                  size="small"
                  value={accountRole}
                  onChange={(e) => setAccountRole(e.target.value as 'primary' | 'secondary' | 'other')}
                  sx={{ width: { xs: '100%', sm: 160 } }}
                >
                  <MenuItem value="primary">Primary</MenuItem>
                  <MenuItem value="secondary">Secondary</MenuItem>
                  <MenuItem value="other">Other</MenuItem>
                </TextField>
              </Stack>

              <TextField
                label="Associated Gmail Address"
                size="small"
                type="email"
                value={gmailAddress}
                onChange={(e) => setGmailAddress(e.target.value)}
                placeholder="e.g. primary.pilgrim@gmail.com"
              />

              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                <TextField
                  label="Registered Mobile Number (will be masked)"
                  size="small"
                  fullWidth
                  value={mobileNumber}
                  onChange={(e) => setMobileNumber(e.target.value)}
                  placeholder="e.g. 9876543210"
                />
                <TextField
                  label="Pilgrims"
                  type="number"
                  size="small"
                  value={pilgrimCount}
                  onChange={(e) => setPilgrimCount(Number(e.target.value))}
                  inputProps={{ min: 1, max: 10 }}
                  sx={{ width: { xs: '100%', sm: 130 } }}
                />
              </Stack>

              <Box>
                <Typography variant="subtitle2" gutterBottom>
                  Account-Specific Preferred Sevas
                </Typography>
                <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                  {['Suprabhatam', 'Thomala Seva', 'Archana', 'Kalyanotsavam', 'Srivari Seva'].map((s) => {
                    const active = preferredSevas.includes(s);
                    return (
                      <Chip
                        key={s}
                        label={s}
                        size="small"
                        color={active ? 'primary' : 'default'}
                        variant={active ? 'filled' : 'outlined'}
                        onClick={() => setPreferredSevas((p) => (active ? p.filter((x) => x !== s) : [...p, s]))}
                      />
                    );
                  })}
                </Stack>
              </Box>

              <FormControlLabel
                control={<Checkbox checked={gmailOAuthConnected} onChange={(e) => setGmailOAuthConnected(e.target.checked)} />}
                label="Enable minimum-scope Gmail booking confirmation detection (gmail.readonly)"
              />
              <FormControlLabel
                control={<Checkbox checked={consentGiven} onChange={(e) => setConsentGiven(e.target.checked)} />}
                label="I give explicit consent to store this personal TTD account metadata isolated to my owner profile."
              />

              <Button variant="contained" startIcon={<Add />} onClick={handleSubmit}>
                Save TTD Account
              </Button>
            </Stack>
          </CardContent>
        </Card>
      </Grid>

      <Grid size={{ xs: 12, md: 6 }}>
        <Card>
          <CardContent sx={{ p: 3 }}>
            <Typography variant="h6" gutterBottom>
              Configured Personal TTD Accounts ({accounts.length})
            </Typography>
            <Stack spacing={2}>
              {accounts.map((acc) => (
                <Card key={acc.id} variant="outlined" sx={{ p: 2 }}>
                  <Stack direction="row" justifyContent="space-between" alignItems="flex-start">
                    <Box>
                      <Stack direction="row" spacing={1} alignItems="center">
                        <Typography fontWeight={700}>{acc.friendlyName}</Typography>
                        <Chip size="small" label={acc.accountRole.toUpperCase()} color={acc.accountRole === 'primary' ? 'primary' : 'secondary'} />
                      </Stack>
                      <Stack direction="row" spacing={1} alignItems="center" sx={{ mt: 0.5 }}>
                        <Email fontSize="small" color="action" />
                        <Typography variant="body2" color="text.secondary">
                          {acc.gmailAddress}
                        </Typography>
                      </Stack>
                      <Stack direction="row" spacing={1} alignItems="center">
                        <PhoneAndroid fontSize="small" color="action" />
                        <Typography variant="body2" color="text.secondary">
                          Mobile: {acc.maskedMobile} • Pilgrims: {acc.pilgrimCount}
                        </Typography>
                      </Stack>
                      {acc.gmailOAuthConnected && (
                        <Chip
                          size="small"
                          icon={<VerifiedUser sx={{ fontSize: 13 }} />}
                          label="Gmail OAuth (gmail.readonly)"
                          color="success"
                          variant="outlined"
                          sx={{ mt: 1 }}
                        />
                      )}
                    </Box>
                    <Stack direction="row" spacing={1}>
                      <Button size="small" variant="outlined" onClick={() => onPrepareForAccount(acc)}>
                        Prepare
                      </Button>
                      <Button size="small" color="error" onClick={() => onDeleteAccount(acc.id)}>
                        <Delete fontSize="small" />
                      </Button>
                    </Stack>
                  </Stack>
                </Card>
              ))}
              {accounts.length === 0 && (
                <Typography variant="body2" color="text.secondary">
                  No TTD accounts configured yet. Add your primary and secondary TTD accounts on the left.
                </Typography>
              )}
            </Stack>
          </CardContent>
        </Card>
      </Grid>
    </Grid>
  );
};
