import React, { useMemo, useState } from 'react';
import { DirectionsBus, CheckBox, Luggage } from '@mui/icons-material';
import {
  Alert,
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

export const PilgrimagePlannerView: React.FC = () => {
  const [reportingHour, setReportingHour] = useState(10);
  const [travelMode, setTravelMode] = useState<'bus' | 'alipiri' | 'srivari'>('bus');
  const [checklist, setChecklist] = useState<Record<string, boolean>>({
    idProof: true,
    dressCode: false,
    ticketPrint: false,
    mobileCharged: false,
  });

  const recommendedArrival = useMemo(() => {
    const bufferHours = travelMode === 'bus' ? 3 : travelMode === 'srivari' ? 5 : 6;
    const arr = (reportingHour - bufferHours + 24) % 24;
    return `${String(arr).padStart(2, '0')}:00 IST (at Tirupati base — ${bufferHours}h buffer before reporting)`;
  }, [reportingHour, travelMode]);

  return (
    <Grid container spacing={3}>
      <Grid size={{ xs: 12, md: 6 }}>
        <Card sx={{ height: '100%' }}>
          <CardContent sx={{ p: 3 }}>
            <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 2 }}>
              <DirectionsBus color="primary" />
              <Typography variant="h6">Tirumala Reporting & Transit Planner</Typography>
            </Stack>

            <Stack spacing={2}>
              <TextField
                select
                label="Darshan / Seva Reporting Hour (IST)"
                size="small"
                value={reportingHour}
                onChange={(e) => setReportingHour(Number(e.target.value))}
              >
                {[6, 8, 10, 12, 14, 16, 18, 20].map((h) => (
                  <MenuItem key={h} value={h}>
                    {String(h).padStart(2, '0')}:00 IST
                  </MenuItem>
                ))}
              </TextField>

              <TextField
                select
                label="Ascent Mode to Tirumala"
                size="small"
                value={travelMode}
                onChange={(e) => setTravelMode(e.target.value as 'bus' | 'alipiri' | 'srivari')}
              >
                <MenuItem value="bus">APSRTC Saptagiri Bus / Ghat Road (~1 hr transit)</MenuItem>
                <MenuItem value="srivari">Srivari Mettu Footpath (~2,388 steps, ~2.5 hrs)</MenuItem>
                <MenuItem value="alipiri">Alipiri Mettu Footpath (~3,550 steps, ~3.5–4 hrs)</MenuItem>
              </TextField>

              <Alert severity="info" sx={{ borderRadius: 3 }}>
                Recommended Tirupati Arrival: <strong>{recommendedArrival}</strong>
              </Alert>
            </Stack>
          </CardContent>
        </Card>
      </Grid>

      <Grid size={{ xs: 12, md: 6 }}>
        <Card sx={{ height: '100%' }}>
          <CardContent sx={{ p: 3 }}>
            <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 2 }}>
              <Luggage color="primary" />
              <Typography variant="h6">Pre-Pilgrimage Readiness Checklist</Typography>
            </Stack>

            <Stack spacing={1}>
              <FormControlLabel
                control={
                  <Checkbox
                    checked={checklist.idProof}
                    onChange={(e) => setChecklist((p) => ({ ...p, idProof: e.target.checked }))}
                  />
                }
                label="Original Photo ID matching TTD ticket (Aadhaar / Passport / Voter ID)"
              />
              <FormControlLabel
                control={
                  <Checkbox
                    checked={checklist.dressCode}
                    onChange={(e) => setChecklist((p) => ({ ...p, dressCode: e.target.checked }))}
                  />
                }
                label="Traditional Indian attire packed (Dhoti/Kurta or Saree/Salwar)"
              />
              <FormControlLabel
                control={
                  <Checkbox
                    checked={checklist.ticketPrint}
                    onChange={(e) => setChecklist((p) => ({ ...p, ticketPrint: e.target.checked }))}
                  />
                }
                label="Downloaded TTD e-Ticket PDF / QR code (printed copy recommended)"
              />
              <FormControlLabel
                control={
                  <Checkbox
                    checked={checklist.mobileCharged}
                    onChange={(e) => setChecklist((p) => ({ ...p, mobileCharged: e.target.checked }))}
                  />
                }
                label="Footwear & electronics deposit plan (counters available near VQC / ATC)"
              />
            </Stack>
            <Stack direction="row" spacing={1} alignItems="center" sx={{ mt: 2 }}>
              <CheckBox color="secondary" fontSize="small" />
              <Typography variant="caption" color="text.secondary">
                {Object.values(checklist).filter(Boolean).length} of 4 readiness items checked
              </Typography>
            </Stack>
          </CardContent>
        </Card>
      </Grid>
    </Grid>
  );
};
