"use client";
import { useEffect, useState } from "react";

// Generic form used to verify the extension on real React-controlled inputs:
// text, email, select, radio, checkbox group, textarea, number, file, plus
// fields the profile doesn't know yet (profile gap, unknown question, sensitive).
export default function MockFormPage() {
  const [v, setV] = useState<Record<string, string>>({});
  const [sent, setSent] = useState<string | null>(null);
  const [interests, setInterests] = useState<string[]>([]);
  const [auth, setAuth] = useState("");
  useEffect(() => { document.title = "Community Mentor Application — MockForm"; }, []);
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setV({ ...v, [k]: e.target.value });
  const skills = ["React", "Node.js", "Python", "Figma"];

  if (sent) {
    return (
      <div className="max-w-xl space-y-2">
        <h1 className="text-xl font-bold">Thanks — we received your form</h1>
        <pre className="overflow-auto rounded border p-3 font-mono text-[11px]">{sent}</pre>
      </div>
    );
  }

  return (
    <div className="max-w-2xl space-y-4">
      <h1 className="text-xl font-bold">Community Mentor Application</h1>
      <p className="text-sm text-neutral-500">A generic React-controlled form — not a job application. Proves the extension understands any form.</p>
      <form
        className="grid grid-cols-2 gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          setSent(JSON.stringify({ ...v, workAuth: auth, interests, school: v.school ?? "", dinosaur: v.dinosaur ?? "" }, null, 2));
        }}
      >
        <label className="text-sm">First name<input className="input-applyx mt-1 w-full" value={v.first ?? ""} onChange={set("first")} required /></label>
        <label className="text-sm">Last name<input className="input-applyx mt-1 w-full" value={v.last ?? ""} onChange={set("last")} required /></label>
        <label className="text-sm">Email address<input type="email" className="input-applyx mt-1 w-full" value={v.email ?? ""} onChange={set("email")} required /></label>
        <label className="text-sm">Mobile number<input type="tel" className="input-applyx mt-1 w-full" value={v.phone ?? ""} onChange={set("phone")} /></label>
        <label className="text-sm">Current city<input className="input-applyx mt-1 w-full" value={v.city ?? ""} onChange={set("city")} /></label>
        <label className="text-sm">Country
          <select className="input-applyx mt-1 w-full" value={v.country ?? ""} onChange={set("country")}>
            <option value="">Select…</option>
            <option value="India">India</option>
            <option value="United States">United States</option>
            <option value="Other">Other</option>
          </select>
        </label>
        <label className="text-sm">University / College<input className="input-applyx mt-1 w-full" value={v.school ?? ""} onChange={set("school")} /></label>
        <label className="text-sm">Graduation year<input type="number" className="input-applyx mt-1 w-full" value={v.grad ?? ""} onChange={set("grad")} /></label>
        <fieldset className="text-sm">
          <legend>Are you legally authorized to work?</legend>
          <label className="mr-3"><input type="radio" name="workAuth" value="Yes" checked={auth === "Yes"} onChange={() => setAuth("Yes")} /> Yes</label>
          <label><input type="radio" name="workAuth" value="No" checked={auth === "No"} onChange={() => setAuth("No")} /> No</label>
        </fieldset>
        <label className="text-sm">Willing to relocate
          <select className="input-applyx mt-1 w-full" value={v.relocate ?? ""} onChange={set("relocate")}>
            <option value="">Select…</option>
            <option value="Yes">Yes</option>
            <option value="No">No</option>
            <option value="Maybe">Maybe</option>
          </select>
        </label>
        <fieldset className="col-span-2 text-sm">
          <legend>Skills</legend>
          {skills.map((s) => (
            <label key={s} className="mr-4"><input type="checkbox" name="skills" value={s} checked={interests.includes(s)} onChange={(e) => setInterests(e.target.checked ? [...interests, s] : interests.filter((x) => x !== s))} /> {s}</label>
          ))}
        </fieldset>
        <label className="text-sm">Expected CTC<input className="input-applyx mt-1 w-full" value={v.ctc ?? ""} onChange={set("ctc")} /></label>
        <label className="text-sm">Tell us about yourself<textarea className="input-applyx mt-1 w-full" style={{ height: "auto" }} rows={2} value={v.about ?? ""} onChange={set("about")} /></label>
        <label className="col-span-2 text-sm">What is your favourite dinosaur?<input className="input-applyx mt-1 w-full" value={v.dinosaur ?? ""} onChange={set("dinosaur")} /></label>
        <label className="text-sm">What is your gender?
          <select className="input-applyx mt-1 w-full" value={v.gender ?? ""} onChange={set("gender")}>
            <option value="">Select…</option><option value="Male">Male</option><option value="Female">Female</option><option value="Prefer not to say">Prefer not to say</option>
          </select>
        </label>
        <label className="text-sm">Resume / CV<input type="file" name="resume" accept="application/pdf" className="mt-2 block" /></label>
        <button type="submit" className="btn-primary col-span-2">Submit application</button>
      </form>
    </div>
  );
}
