import React, { useEffect, useState } from 'react';
import eventBus from '../EventBus';
import { formatTime } from './RaceHudGauges';
import { lapVerdict, type LapResult } from '../../Racing/Leaderboard/lapResult';

// how long a lap's result stays up, ms (the fade is in style.css)
const SHOW_MS = 7000;

// a lap's result once it's in, top middle: its time, a new best or how far
// off yours, and where your best is on the board it went on. it keeps
// listening while hidden (the garage, photo mode), so a result that lands
// then still shows after
const LapResultBanner = ({ hidden }: { hidden: boolean }) => {
    const [result, setResult] = useState<LapResult | null>(null);

    useEffect(() => {
        const onResult = (next: LapResult) => {
            if (next && Number.isFinite(next.lapTimeMs)) setResult(next);
        };
        // a result of the track left behind isn't news on the way back
        const onTrack = () => setResult(null);
        eventBus.on('race:lapResult', onResult);
        eventBus.on('race:trackState', onTrack);
        return () => {
            eventBus.remove('race:lapResult', onResult);
            eventBus.remove('race:trackState', onTrack);
        };
    }, []);

    // its time only runs while it can be seen
    useEffect(() => {
        if (!result || hidden) return undefined;
        const timer = window.setTimeout(() => setResult(null), SHOW_MS);
        return () => window.clearTimeout(timer);
    }, [result, hidden]);

    if (!result || hidden) return null;
    const verdict = lapVerdict(result, formatTime);
    return (
        <div className={`lap-result ${verdict.tone}`} role="status" key={result.id} data-prevent-click>
            <span className="lap-result-time">{formatTime(result.lapTimeMs)}</span>
            <strong>{verdict.title}</strong>
            <small>{verdict.detail}</small>
        </div>
    );
};

export default LapResultBanner;
