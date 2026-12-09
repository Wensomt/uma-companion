export async function explainRace(report, ai) {
  const candidates = report.skillSummary.filter(row => row.activationScenarios);
  const options = [...new Set([
    ...candidates.filter(row => row.activationScenarios < row.scenarioCount).map(row => row.id),
    ...candidates.slice(0, 4).map(row => row.id),
  ])].slice(0, 8);
  if (!options.length) return { mode: 'engine', skillId: null };
  const fallback = { mode: 'engine', skillId: options[0] };
  const address = await ai.connect();
  if (!address) return fallback;
  try {
    const origin = new URL(address);
    if (origin.protocol !== 'http:' || origin.hostname !== '127.0.0.1' || origin.username || origin.password) return fallback;
    const response = await fetch(new URL('/v1/chat/completions', origin), {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20000), headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ temperature: 0, max_tokens: 40,
        response_format: { type: 'json_schema', schema: { type: 'object', additionalProperties: false,
          required: ['skillId'], properties: { skillId: { enum: options } } } },
        messages: [{ role: 'system', content: 'Pick one measured skill to highlight for this race comparison. Prefer a positive time gain and an instructive contrast in activations across conditions. Return only its skillId.' },
          { role: 'user', content: JSON.stringify(report.summary.map(({ course, season, groundCondition, skills }) =>
            ({ course: course.name, season, groundCondition, skills: skills.filter(skill => options.includes(skill.id)).map(
              ({ id, name, activated, tested, gains, rankGain }) => ({ id, name, activated, tested, gains, rankGain })) }))) }] }),
    });
    if (!response.ok) return fallback;
    const completion = await response.json();
    const { skillId } = JSON.parse(completion.choices?.[0]?.message?.content);
    return options.includes(skillId) ? { mode: 'model', skillId } : fallback;
  } catch {
    return fallback;
  }
}
