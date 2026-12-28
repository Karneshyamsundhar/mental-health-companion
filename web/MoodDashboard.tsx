import { type FormEvent, useCallback, useEffect, useState } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { type Helpline, type Mood, type MoodDay, api, messageOf } from './api.ts';
import { Helplines } from './Helplines.tsx';

const LABELS = ['Very low', 'Low', 'Okay', 'Good', 'Very good'];
const RANGES = [7, 30, 90];
const DAY_MS = 24 * 60 * 60 * 1000;

const labelOf = (score: number) => LABELS[Math.round(score) - 1] ?? '';
const shortDate = (time: number) =>
  new Date(time).toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' });

export default function MoodDashboard({ helplines }: { helplines: Helpline[] }) {
  const [days, setDays] = useState(30);
  const [data, setData] = useState<{ trend: MoodDay[]; entries: Mood[] } | null>(null);
  const [score, setScore] = useState(0);
  const [note, setNote] = useState('');
  const [showHelp, setShowHelp] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setData(await api.moods(days));
      setError('');
    } catch (failure) {
      setError(messageOf(failure));
    }
  }, [days]);

  useEffect(() => {
    void load();
  }, [load]);

  async function save(event: FormEvent) {
    event.preventDefault();
    try {
      const saved = await api.addMood(score, note);
      setShowHelp(saved.crisis);
      setScore(0);
      setNote('');
      await load();
    } catch (failure) {
      setError(messageOf(failure));
    }
  }

  async function remove(id: number) {
    try {
      await api.deleteMood(id);
      await load();
    } catch (failure) {
      setError(messageOf(failure));
    }
  }

  // Dates become numbers so that days without an entry still take up space on the axis.
  const points = data?.trend.map((day) => ({ ...day, time: Date.parse(day.day) })) ?? [];
  const now = Date.now() - new Date().getTimezoneOffset() * 60_000;
  const today = Math.floor(now / DAY_MS) * DAY_MS;
  const entries = data?.entries ?? [];
  const average = entries.reduce((sum, entry) => sum + entry.score, 0) / (entries.length || 1);

  return (
    <div className="mood">
      <form className="panel" onSubmit={save}>
        <h2>How are you right now?</h2>
        <fieldset className="scale">
          <legend className="visually-hidden">Mood</legend>
          {LABELS.map((label, index) => (
            <label key={label}>
              <input
                type="radio"
                name="score"
                checked={score === index + 1}
                onChange={() => setScore(index + 1)}
              />
              <span>{label}</span>
            </label>
          ))}
        </fieldset>
        <label>
          Note (optional)
          <textarea
            rows={2}
            maxLength={500}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
        </label>
        <button disabled={!score}>Save mood</button>
      </form>

      {showHelp && (
        <section className="panel support" role="alert">
          <h2>You don't have to handle this alone</h2>
          <p>Your note sounds very painful. Please consider talking to someone now.</p>
          <Helplines items={helplines} />
        </section>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      <section className="panel">
        <div className="heading">
          <h2>Your mood over time</h2>
          <div role="group" aria-label="Period">
            {RANGES.map((range) => (
              <button
                key={range}
                className="tab"
                aria-pressed={days === range}
                onClick={() => setDays(range)}
              >
                {range} days
              </button>
            ))}
          </div>
        </div>
        {entries.length > 0 ? (
          <>
            <p>
              {entries.length} {entries.length === 1 ? 'entry' : 'entries'}, averaging{' '}
              {average.toFixed(1)} out of 5 ({labelOf(average).toLowerCase()}).
            </p>
            <ResponsiveContainer width="100%" height={260}>
              <LineChart data={points} margin={{ top: 8, right: 16, bottom: 0, left: 8 }}>
                <CartesianGrid vertical={false} stroke="#e1e4ee" />
                <XAxis
                  dataKey="time"
                  type="number"
                  domain={[today - (days - 1) * DAY_MS, today]}
                  tickFormatter={shortDate}
                  tickCount={6}
                  stroke="#5d6480"
                />
                <YAxis
                  domain={[1, 5]}
                  ticks={[1, 2, 3, 4, 5]}
                  tickFormatter={labelOf}
                  width={76}
                  stroke="#5d6480"
                />
                <Tooltip
                  labelFormatter={(time) => shortDate(Number(time))}
                  formatter={(value) => [`${value} out of 5`, 'Average']}
                />
                <Line
                  dataKey="average"
                  type="linear"
                  stroke="#3d4f8f"
                  strokeWidth={2}
                  dot={{ r: 4, fill: '#3d4f8f' }}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
            <ul className="entries">
              {entries.slice(0, 20).map((entry) => (
                <li key={entry.id}>
                  <div>
                    <strong>{labelOf(entry.score)}</strong>
                    <small>
                      {new Date(entry.createdAt).toLocaleString(undefined, {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}
                    </small>
                    {entry.note && <p>{entry.note}</p>}
                  </div>
                  <button className="link" onClick={() => void remove(entry.id)}>
                    Delete
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : (
          data && <p>No entries in this period. Save a mood above to start your chart.</p>
        )}
      </section>
    </div>
  );
}
