import { ServerConnections } from 'lib/jellyfin-apiclient';
import appSettings from 'scripts/settings/appSettings';

function getCacheUrl(api, itemId, id) {
    const url = api.getUri(`/Videos/${itemId}/TranscodeCache`);
    return id ? `${url}/${id}` : url;
}

// The axios instance does not authenticate requests by itself
function getHeaders(api) {
    return { Authorization: api.authorizationHeader };
}

/** Whether the server is transcoding the video, or going to. */
export function isActive(entry) {
    return entry?.State === 'Queued' || entry?.State === 'Transcoding';
}

/** Gets the cached transcodes of an item for the current device. */
export async function getCachedTranscodes(item) {
    const api = ServerConnections.getApi(item.ServerId);
    const { data } = await api.axiosInstance.get(getCacheUrl(api, item.Id), {
        headers: getHeaders(api),
        params: { deviceId: api.deviceInfo.id }
    });
    return data;
}

/**
 * Asks the server to transcode a video in the background.
 * @param {string} serverId The server id.
 * @param {string} transcodingUrl The HLS url that would be used for playback.
 * @param {number} startPositionTicks The position to start from.
 * @returns {Promise<object>} The cached transcode.
 */
export async function requestCachedTranscode(serverId, transcodingUrl, startPositionTicks) {
    const api = ServerConnections.getApi(serverId);
    const [ path, query ] = transcodingUrl.split('?');
    const itemId = /\/videos\/([^/]+)\//i.exec(path)?.[1];
    if (!itemId) {
        throw new Error('Unexpected transcoding url');
    }

    const params = new URLSearchParams(query);
    for (const name of Array.from(params.keys())) {
        // The token is sent in a header
        if ([ 'apikey', 'api_key', 'starttimeticks' ].includes(name.toLowerCase())) {
            params.delete(name);
        }
    }
    params.set('StartTimeTicks', String(startPositionTicks || 0));

    const { data } = await api.axiosInstance.post(`${getCacheUrl(api, itemId)}?${params}`, null, {
        headers: getHeaders(api)
    });
    return data;
}

/** Stops transcoding in the background. Finished parts are kept. */
export async function cancelCachedTranscode(item, id) {
    const api = ServerConnections.getApi(item.ServerId);
    await api.axiosInstance.delete(getCacheUrl(api, item.Id, id), {
        headers: getHeaders(api)
    });
}

/**
 * Finds the cached transcode that fits the selected version and tracks.
 * @param {any[]} entries The cached transcodes, most recently used first.
 * @param {object} item The item.
 * @param {object} options The playback options.
 * @returns {any} The cached transcode or null.
 */
export function findCachedTranscode(entries, item, options) {
    const mediaSourceId = options.mediaSourceId || item.Id;
    const mediaSource = item.MediaSources?.find(source => source.Id === mediaSourceId);
    const audioStreamIndex = parseInt(options.audioStreamIndex, 10);
    const subtitleStreamIndex = parseInt(options.subtitleStreamIndex, 10);
    const subtitleStream = mediaSource?.MediaStreams?.find(stream => stream.Index === subtitleStreamIndex);
    // Text subtitles are usually sent separately, in which case they are not part of the transcode
    const canBeSeparate = !subtitleStream
        || (subtitleStream.IsTextSubtitleStream && !appSettings.alwaysBurnInSubtitleWhenTranscoding());

    return entries.find(entry => {
        if (entry.MediaSourceId && entry.MediaSourceId !== mediaSourceId) {
            return false;
        }

        if (entry.AudioStreamIndex != null && !Number.isNaN(audioStreamIndex) && entry.AudioStreamIndex !== audioStreamIndex) {
            return false;
        }

        return entry.SubtitleStreamIndex == null || entry.SubtitleStreamIndex < 0 ?
            canBeSeparate :
            entry.SubtitleStreamIndex === subtitleStreamIndex;
    }) || null;
}
