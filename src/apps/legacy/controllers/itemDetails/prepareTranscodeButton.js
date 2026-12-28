import { BaseItemKind } from '@jellyfin/sdk/lib/generated-client/models/base-item-kind';
import { VideoType } from '@jellyfin/sdk/lib/generated-client/models/video-type';

import { playbackManager } from 'components/playback/playbackmanager';
import toast from 'components/toast/toast';
import globalize from 'lib/globalize';
import { ServerConnections } from 'lib/jellyfin-apiclient';
import * as transcodeCache from 'utils/transcodeCache';

const SUPPORTED_TYPES = [ BaseItemKind.Movie, BaseItemKind.Episode, BaseItemKind.Video ];
const POLL_INTERVAL_MS = 10000;

/**
 * The button that transcodes a video for the current device, so it can be played later.
 * @param {HTMLElement} view The item details view.
 * @param {(startPosition: number) => object} getPlayOptions Gets the playback options selected in the view.
 */
export default function createPrepareTranscodeButton(view, getPlayOptions) {
    const button = view.querySelector('.btnPrepareTranscode');
    const icon = button.querySelector('.detailButton-icon');
    const text = button.querySelector('.detailButton-text');

    let item = null;
    let entry = null;
    let timer = null;
    let isBusy = false;
    // Increased when the shown item changes, so late responses for another item are ignored
    let version = 0;

    function render() {
        const isActive = transcodeCache.isActive(entry);
        const percentage = Math.floor(entry?.CompletionPercentage || 0);

        let iconName = 'cached';
        let title = globalize.translate('PrepareForDevice');
        if (isActive) {
            iconName = 'hourglass_empty';
            title = globalize.translate(entry.State === 'Queued' ? 'PrepareForDeviceQueued' : 'PrepareForDeviceActive', percentage);
        } else if (entry?.State === 'Ready') {
            iconName = 'offline_pin';
            title = globalize.translate('PrepareForDeviceReady');
        } else if (percentage > 0) {
            title = globalize.translate('PrepareForDevicePartial', percentage);
        }

        icon.classList.remove('cached', 'hourglass_empty', 'offline_pin');
        icon.classList.add(iconName);
        text.textContent = isActive ? `${percentage}%` : '';
        text.classList.toggle('hide', !isActive);
        button.title = title;
    }

    function setEntry(newEntry) {
        entry = newEntry;
        render();

        clearTimeout(timer);
        timer = transcodeCache.isActive(entry) ? setTimeout(refresh, POLL_INTERVAL_MS) : null;
    }

    function hide() {
        version++;
        clearTimeout(timer);
        timer = null;
        item = null;
        entry = null;
        button.classList.add('hide');
    }

    async function refresh() {
        if (!item || isBusy) return;

        const currentVersion = ++version;
        const currentItem = item;

        try {
            const user = await ServerConnections.getApiClient(currentItem.ServerId).getCurrentUser();
            const info = user.Policy.EnableVideoPlaybackTranscoding ?
                await transcodeCache.getCachedTranscodes(currentItem) :
                null;
            if (currentVersion !== version) return;

            if (!info?.IsEnabled) {
                hide();
                return;
            }

            setEntry(transcodeCache.findCachedTranscode(info.Items, currentItem, getPlayOptions(0)));
            button.classList.remove('hide');
        } catch (err) {
            if (currentVersion !== version) return;
            console.error('[prepareTranscodeButton] failed to get cached transcodes', err);

            if (transcodeCache.isActive(entry)) {
                // Probably a temporary problem, so keep showing the last known progress
                setEntry(entry);
            } else {
                hide();
            }
        }
    }

    async function toggle() {
        const currentItem = item;

        if (transcodeCache.isActive(entry)) {
            await transcodeCache.cancelCachedTranscode(currentItem, entry.Id);
            toast(globalize.translate('MessagePrepareCancelled'));
            return;
        }

        const result = await playbackManager.prepareTranscode(
            currentItem,
            getPlayOptions(currentItem.UserData?.PlaybackPositionTicks || 0)
        );

        if (!result) {
            toast(globalize.translate('MessagePrepareNotNeeded'));
        } else if (result.State === 'Ready') {
            toast(globalize.translate('MessagePrepareReady'));
        } else {
            toast(globalize.translate('MessagePrepareStarted'));
        }
    }

    async function onClick() {
        if (!item || isBusy) return;

        isBusy = true;
        // Responses that are still on their way are outdated after this
        version++;
        clearTimeout(timer);

        try {
            await toggle();
        } catch (err) {
            console.error('[prepareTranscodeButton] request failed', err);
            // The playback manager rejects without a reason if it already showed a message
            if (err) {
                toast(globalize.translate(err.response?.status === 400 ? 'MessagePrepareNotSupported' : 'ErrorDefault'));
            }
        } finally {
            isBusy = false;
        }

        await refresh();
    }

    button.addEventListener('click', onClick);

    return {
        /** Shows the button for an item, if the item can be prepared. */
        show(newItem) {
            hide();

            if (newItem
                && SUPPORTED_TYPES.includes(newItem.Type)
                && newItem.VideoType === VideoType.VideoFile
                && playbackManager.canPlay(newItem)) {
                item = newItem;
                void refresh();
            }
        },
        /** Updates the status, e.g. after another track was selected. */
        refresh,
        hide
    };
}
