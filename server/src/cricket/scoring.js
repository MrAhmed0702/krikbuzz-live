const BALLS_PER_OVER = 6;

export function createScore(lastSeq = 0){
    if(!Number.isSafeInteger(lastSeq) || lastSeq < 0){
        throw new RangeError('Invalid lastSeq value');
    }

    return {
        totalRuns: 0,
        wickets: 0,
        legalBalls: 0,
        lastSeq
    };  
};