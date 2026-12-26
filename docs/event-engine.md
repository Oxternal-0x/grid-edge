# Event detector v0

Requires score, at least two components, and confidence >=.4. Score >=40 starts WATCHING; >=60 is ACTIVE; below 40 resolves. >=80 is HIGH severity. At most one current MISO event is selected by start time. Repeated evaluation timestamps do not append duplicate timeline items. After resolution a later qualifying observation creates a new UUID.

Event writes and timeline/evidence upserts are transactional. Evidence uses explicit CALCULATED SIGNAL, INTERPRETATION, and HYPOTHESIS categories. The ingestion pipeline attaches OBSERVED FACT evidence with provider, metric, timestamp, units and location. It does not assert unverified operational causes. Signal snapshots contain the component values/reasons. Event timelines retain UTC timestamps; UI renders America/Chicago.

Missing or stale inputs do not automatically resolve an event. It remains in its last evaluated state with an aged timestamp visible. No claim of continuing verified grid stress follows from a historical ACTIVE state. Debounce, hysteresis, individual observed-feature transitions, forecast-vintage research, and causal lead/lag attribution require later iterations.
