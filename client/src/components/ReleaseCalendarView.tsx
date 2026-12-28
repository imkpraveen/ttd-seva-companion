import React, { useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  EventAvailable,
  Schedule,
} from '@mui/icons-material';
import {
  Box,
  Card,
  CardContent,
  Chip,
  Grid2 as Grid,
  IconButton,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material';
import { ReleaseAnnouncement } from '../types/domain';

interface Props {
  releases: ReleaseAnnouncement[];
  onSelectRelease: (release: ReleaseAnnouncement) => void;
}

export const ReleaseCalendarView: React.FC<Props> = ({ releases, onSelectRelease }) => {
  const initialDate = useMemo(() => {
    const firstDated = releases.find((r) => Boolean(r.releaseDate));
    if (firstDated?.releaseDate) {
      const d = new Date(firstDated.releaseDate);
      if (!Number.isNaN(d.getTime())) return new Date(d.getFullYear(), d.getMonth(), 1);
    }
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  }, [releases]);

  const [currentMonth, setCurrentMonth] = useState<Date>(initialDate);

  const year = currentMonth.getFullYear();
  const month = currentMonth.getMonth();
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const monthPrefix = `${year}-${String(month + 1).padStart(2, '0')}`;

  const eventsByDay = useMemo(() => {
    const map = new Map<string, Array<{ label: string; kind: 'release' | 'reg_deadline' | 'pay_deadline'; release: ReleaseAnnouncement }>>();
    for (const r of releases) {
      if (r.releaseDate && r.releaseDate.startsWith(monthPrefix)) {
        const list = map.get(r.releaseDate) || [];
        list.push({ label: `${r.serviceName} (${r.releaseTime || 'TBD'})`, kind: 'release', release: r });
        map.set(r.releaseDate, list);
      }
      if (r.registrationDeadline && r.registrationDeadline.startsWith(monthPrefix)) {
        const list = map.get(r.registrationDeadline) || [];
        list.push({ label: `Reg Deadline: ${r.serviceName}`, kind: 'reg_deadline', release: r });
        map.set(r.registrationDeadline, list);
      }
      if (r.paymentDeadline && r.paymentDeadline.startsWith(monthPrefix)) {
        const list = map.get(r.paymentDeadline) || [];
        list.push({ label: `Pay Deadline: ${r.serviceName}`, kind: 'pay_deadline', release: r });
        map.set(r.paymentDeadline, list);
      }
    }
    return map;
  }, [releases, monthPrefix]);

  const cells: Array<number | null> = [
    ...Array.from({ length: firstDay }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];

  return (
    <Card>
      <CardContent sx={{ p: 3 }}>
        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
          <Stack direction="row" spacing={1.5} alignItems="center">
            <EventAvailable color="primary" />
            <Typography variant="h6">
              {currentMonth.toLocaleString('en-US', { month: 'long', year: 'numeric' })}
            </Typography>
          </Stack>
          <Stack direction="row" spacing={1} alignItems="center">
            <Chip label="Confirmed" size="small" color="success" variant="outlined" />
            <Chip label="Tentative (Predicted)" size="small" color="warning" variant="outlined" />
            <IconButton onClick={() => setCurrentMonth(new Date(year, month - 1, 1))}>
              <ChevronLeft />
            </IconButton>
            <IconButton onClick={() => setCurrentMonth(new Date(year, month + 1, 1))}>
              <ChevronRight />
            </IconButton>
          </Stack>
        </Stack>

        <Grid container spacing={1} columns={7}>
          {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
            <Grid size={1} key={d}>
              <Typography variant="caption" fontWeight={700} color="text.secondary" sx={{ pl: 1 }}>
                {d}
              </Typography>
            </Grid>
          ))}

          {cells.map((day, idx) => {
            if (day === null) {
              return <Grid size={1} key={`empty-${idx}`} />;
            }
            const dateStr = `${monthPrefix}-${String(day).padStart(2, '0')}`;
            const dayEvents = eventsByDay.get(dateStr) || [];

            return (
              <Grid size={1} key={dateStr}>
                <Box
                  sx={{
                    minHeight: 96,
                    p: 1,
                    borderRadius: 2.5,
                    border: '1px solid #EFE7DF',
                    bgcolor: dayEvents.length > 0 ? '#FFFBF7' : '#FFFFFF',
                  }}
                >
                  <Typography variant="caption" fontWeight={700}>
                    {day}
                  </Typography>
                  <Stack spacing={0.5} sx={{ mt: 0.5 }}>
                    {dayEvents.map((ev, i) => (
                      <Tooltip key={i} title={`${ev.label} • ${ev.release.confirmationStatus.toUpperCase()}`}>
                        <Chip
                          size="small"
                          icon={<Schedule sx={{ fontSize: 13 }} />}
                          label={ev.label}
                          onClick={() => onSelectRelease(ev.release)}
                          color={
                            ev.kind !== 'release'
                              ? 'secondary'
                              : ev.release.confirmationStatus === 'confirmed'
                                ? 'success'
                                : 'warning'
                          }
                          variant={ev.release.confirmationStatus === 'confirmed' ? 'filled' : 'outlined'}
                          sx={{
                            height: 'auto',
                            py: 0.25,
                            '& .MuiChip-label': {
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              fontSize: '0.68rem',
                            },
                          }}
                        />
                      </Tooltip>
                    ))}
                  </Stack>
                </Box>
              </Grid>
            );
          })}
        </Grid>
      </CardContent>
    </Card>
  );
};
