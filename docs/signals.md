# Deterministic signals v0

All scores are provisional research heuristics. No causal or trading claim is generated.

Load surprise = hourly actual − same-hour forecast, both EIA average MW. Percent uses forecast as denominator; zero/nonpositive denominators yield unavailable. Rolling mean, population standard deviation and z-score use retained paired observations (up to four days). Z-score needs 24 samples and nonzero variance. Percentile is empirical inclusive rank, not a probability. Baseline currently includes the evaluated sample and is descriptive, not a predictive anomaly model.

Rate infrastructure supports 10, 30, 60 and 240 minutes with an observation within 30 seconds of the target. No interpolation. Delta is endpoint difference; percent uses absolute prior value; slope is delta/minutes; acceleration is difference of two consecutive slopes/minutes. History is from the same provider and metric. Current values must be fresh; historical reference observations may naturally be older.

Generation shares use positive fuel output excluding imports. Changes are signed MW. Generation Shift uses the sum of absolute 60-minute category changes divided by current total generation. Requires all currently displayed categories to have interval history; no claim that switching was causally forced.

Weather Stress is the maximum of grid-relevant alert severity, thermal extremes and high wind. Temperature: 32°C to 42°C scales 0–100; −10°C to −25°C scales 0–100. Wind: 50–100 km/h. Relevant Moderate/Severe/Extreme alerts map to 40/75/100; ordinary conditions and unrelated alerts do not contribute. No climatological temperature anomaly is invented.

Composite base weights:

| Component                | Full-scale raw threshold | Weight |
| ------------------------ | ------------------------ | ------ |
| Positive load surprise   | 8%                       | .35    |
| Generation shift         | 20%                      | .25    |
| Weather stress           | 100                      | .20    |
| Positive 60m load change | 10%                      | .20    |

Normalization clips to [0,100]. Available weights are renormalized for score, but confidence is reduced by missing weight. Confidence is capped at .8 and reduced for delayed current inputs. Stale/demo/error values cannot supply current components. A missing score is null, not zero. Every component retains raw/normalized/weight/contribution/reason. Thresholds require retrospective calibration before operational use.
