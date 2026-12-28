import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    post: vi.fn(),
    burnIn: vi.fn()
}));

vi.mock('lib/jellyfin-apiclient', () => ({
    ServerConnections: {
        getApi: () => ({
            authorizationHeader: 'token',
            getUri: (path: string) => `http://server${path}`,
            axiosInstance: { post: mocks.post }
        })
    }
}));
vi.mock('scripts/settings/appSettings', () => ({
    default: { alwaysBurnInSubtitleWhenTranscoding: mocks.burnIn }
}));

import { findCachedTranscode, isActive, requestCachedTranscode } from './transcodeCache';

const item = {
    Id: 'a',
    MediaSources: [{
        Id: 'a',
        MediaStreams: [
            { Index: 3, IsTextSubtitleStream: true },
            { Index: 4, IsTextSubtitleStream: false }
        ]
    }]
};

const entry = (values: object) => ({ Id: '1', MediaSourceId: 'a', AudioStreamIndex: 1, State: 'Ready', ...values });
const options = (values: object = {}) => ({ mediaSourceId: 'a', audioStreamIndex: '1', subtitleStreamIndex: '-1', ...values });

describe('transcodeCache', () => {
    beforeEach(() => {
        mocks.post.mockReset().mockResolvedValue({ data: { Id: '1' } });
        mocks.burnIn.mockReset().mockReturnValue(false);
    });

    it('should only treat queued and running transcodes as active', () => {
        expect([ 'Partial', 'Queued', 'Transcoding', 'Ready' ].map(State => isActive({ State })))
            .toEqual([ false, true, true, false ]);
        expect(isActive(null)).toBe(false);
    });

    it('should request the transcode without the token', async () => {
        await requestCachedTranscode('server', '/videos/0a-1b/master.m3u8?DeviceId=x&VideoCodec=av1,h264&ApiKey=secret&StartTimeTicks=5', 70);

        expect(mocks.post.mock.calls[0][2]).toEqual({ headers: { Authorization: 'token' } });
        const url = new URL(mocks.post.mock.calls[0][0]);
        expect(url.pathname).toBe('/Videos/0a-1b/TranscodeCache');
        expect(Object.fromEntries(url.searchParams)).toEqual({ DeviceId: 'x', VideoCodec: 'av1,h264', StartTimeTicks: '70' });
    });

    it('should reject other urls', async () => {
        await expect(requestCachedTranscode('server', '/other?x=1', 0)).rejects.toThrow();
        expect(mocks.post).not.toHaveBeenCalled();
    });

    it('should match the version and the audio track', () => {
        expect(findCachedTranscode([ entry({}) ], item, options())).not.toBeNull();
        expect(findCachedTranscode([ entry({}) ], item, options({ audioStreamIndex: '2' }))).toBeNull();
        expect(findCachedTranscode([ entry({ MediaSourceId: 'b' }) ], item, options())).toBeNull();
    });

    it('should match burned in subtitles only', () => {
        const plain = entry({ Id: 'plain' });
        const burned = entry({ Id: 'burned', SubtitleStreamIndex: 4 });
        const find = (subtitleStreamIndex: string) => findCachedTranscode([ burned, plain ], item, options({ subtitleStreamIndex }))?.Id;

        expect(find('-1')).toBe('plain');
        expect(find('3')).toBe('plain');
        expect(find('4')).toBe('burned');
        expect(findCachedTranscode([ plain ], item, options({ subtitleStreamIndex: '4' }))).toBeNull();

        mocks.burnIn.mockReturnValue(true);
        expect(findCachedTranscode([ plain ], item, options({ subtitleStreamIndex: '3' }))).toBeNull();
    });
});
