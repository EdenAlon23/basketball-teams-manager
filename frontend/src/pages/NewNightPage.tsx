import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import { Avatar } from "../components/Avatar";
import { PageHeader } from "../components/PageHeader";
import { PlayerEditor } from "../components/PlayerEditor";
import { FORMAT_DEFAULTS, PLAYERS_PER_SIDE } from "../domain/rules";
import { GAME_FORMATS, type GameFormat, type ScoringSystem } from "../models";
import { useData } from "../store/useData";
import { todayLocal } from "../utils/format";
import { FORMAT_LABEL, SCORING_LABEL } from "../utils/labels";

export function NewNightPage() {
  const navigate = useNavigate();
  const players = useData((s) => s.players);
  const settings = useData((s) => s.settings);
  const createNight = useData((s) => s.createNight);

  const [title, setTitle] = useState("מפגש כדורסל");
  const [date, setDate] = useState(todayLocal());
  const [location, setLocation] = useState("");
  const [format, setFormat] = useState<GameFormat>(settings.defaultFormat);
  const [minutes, setMinutes] = useState(
    FORMAT_DEFAULTS[settings.defaultFormat].minutes,
  );
  const [target, setTarget] = useState<string>(
    String(FORMAT_DEFAULTS[settings.defaultFormat].target ?? ""),
  );
  const [scoring, setScoring] = useState<ScoringSystem>(
    FORMAT_DEFAULTS[settings.defaultFormat].scoring,
  );
  const [attending, setAttending] = useState<Set<string>>(new Set());
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pickFormat = (f: GameFormat) => {
    setFormat(f);
    setMinutes(FORMAT_DEFAULTS[f].minutes);
    setTarget(String(FORMAT_DEFAULTS[f].target ?? ""));
    setScoring(FORMAT_DEFAULTS[f].scoring);
  };

  const toggle = (id: string) =>
    setAttending((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const need = PLAYERS_PER_SIDE[format] * 2;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const t = target.trim() === "" ? null : Number(target);
    if (!title.trim()) return setError("צריך שם למפגש");
    if (!Number.isFinite(minutes) || minutes < 0 || minutes > 60)
      return setError("זמן משחק בין 0 ל-60 דקות");
    if (t !== null && (!Number.isInteger(t) || t < 1 || t > 200))
      return setError("ניקוד יעד בין 1 ל-200, או ריק");
    if (attending.size < 2) return setError("בחרו לפחות 2 שחקנים שהגיעו");
    const id = createNight({
      title: title.trim().slice(0, 80),
      date,
      location: location.trim().slice(0, 80),
      format,
      scoring,
      gameMinutes: minutes,
      targetScore: t,
      shuffleMode: "balanced",
      attendeeIds: [...attending],
    });
    navigate(`/nights/${id}`);
  };

  return (
    <>
      <form onSubmit={submit} noValidate>
        <PageHeader
          title="מפגש חדש"
          subtitle="סוג משחק, מי הגיע, ויאללה לחלק קבוצות"
        />

        <section className="card mb-4 p-5">
          <h2 className="mb-3 text-lg font-bold">סוג משחק</h2>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
            {GAME_FORMATS.map((f) => (
              <button
                key={f}
                type="button"
                aria-pressed={format === f}
                onClick={() => pickFormat(f)}
                className="rounded-xl border border-line bg-panel-2 p-3 text-center transition aria-pressed:scale-[1.03] aria-pressed:border-ball aria-pressed:bg-ball aria-pressed:text-ball-ink"
              >
                <span className="block text-2xl font-black">
                  {FORMAT_LABEL[f]}
                </span>
                <span className="text-xs opacity-80">
                  {PLAYERS_PER_SIDE[f] * 2} שחקנים
                </span>
              </button>
            ))}
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <div>
              <label className="label" htmlFor="nn-min">
                דקות למשחק (0 = בלי שעון)
              </label>
              <input
                id="nn-min"
                className="input"
                type="number"
                min={0}
                max={60}
                value={minutes}
                onChange={(e) => setMinutes(Number(e.target.value))}
              />
            </div>
            <div>
              <label className="label" htmlFor="nn-target">
                משחקים עד (נקודות)
              </label>
              <input
                id="nn-target"
                className="input"
                inputMode="numeric"
                placeholder="בלי יעד"
                value={target}
                onChange={(e) =>
                  setTarget(e.target.value.replace(/\D/g, "").slice(0, 3))
                }
              />
            </div>
            <fieldset>
              <legend className="label">ספירת נקודות</legend>
              <div className="flex flex-wrap gap-2">
                {(["classic", "street"] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    className="chip"
                    aria-pressed={scoring === s}
                    onClick={() => setScoring(s)}
                  >
                    {SCORING_LABEL[s]}
                  </button>
                ))}
              </div>
            </fieldset>
          </div>
        </section>

        <section className="card mb-4 grid gap-4 p-5 sm:grid-cols-3">
          <div>
            <label className="label" htmlFor="nn-title">
              שם המפגש
            </label>
            <input
              id="nn-title"
              className="input"
              value={title}
              maxLength={80}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <div>
            <label className="label" htmlFor="nn-date">
              תאריך
            </label>
            <input
              id="nn-date"
              className="input"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>
          <div>
            <label className="label" htmlFor="nn-loc">
              מקום
            </label>
            <input
              id="nn-loc"
              className="input"
              placeholder="אולם / מגרש"
              value={location}
              maxLength={80}
              onChange={(e) => setLocation(e.target.value)}
            />
          </div>
        </section>

        <section className="card mb-4 p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-bold">
              מי הגיע? <span className="text-ball">{attending.size}</span>
              <span className="ms-2 text-sm font-normal text-muted">
                {attending.size < need
                  ? `צריך ${need} למשחק מלא`
                  : `מספיק ל-${Math.floor(attending.size / (need / 2))} קבוצות`}
              </span>
            </h2>
            <div className="flex gap-2">
              <button
                type="button"
                className="btn"
                onClick={() => setAttending(new Set(players.map((p) => p.id)))}
              >
                כולם
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => setAttending(new Set())}
              >
                ניקוי
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => setAdding(true)}
              >
                + שחקן
              </button>
            </div>
          </div>
          {players.length === 0 && (
            <p className="text-muted">
              אין עדיין שחקנים במאגר. הוסיפו עם "+ שחקן".
            </p>
          )}
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-7">
            {players.map((p) => {
              const on = attending.has(p.id);
              return (
                <li key={p.id}>
                  <button
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggle(p.id)}
                    className={`flex w-full flex-col items-center gap-1 rounded-xl border p-2 transition ${on ? "border-ball bg-ball/15" : "border-line opacity-60"}`}
                  >
                    <Avatar playerId={p.id} name={p.name} />
                    <span className="text-sm font-semibold">{p.name}</span>
                    <span className="text-xs text-muted">{p.position}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>

        {error && (
          <p role="alert" className="mb-3 font-medium text-bad">
            {error}
          </p>
        )}
        <button
          type="submit"
          className="btn btn-primary w-full text-lg sm:w-auto"
        >
          יצירת מפגש וחלוקת קבוצות
        </button>
      </form>
      {/* Outside the session form: a form nested in a form is invalid HTML and swallowed the editor's submit. */}
      <PlayerEditor
        open={adding}
        player={null}
        onClose={() => setAdding(false)}
      />
    </>
  );
}
