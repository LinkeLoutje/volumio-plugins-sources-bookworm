'use strict';

const axios = require('axios');
const { findTrack, findAlbum } = require('./matcher');
const { PluginError } = require('./errors');

// Eén gedeelde client met timeout: een hangende Volumio-API mag de
// volgende scans niet blokkeren.
const api = axios.create({
    baseURL: 'http://127.0.0.1:3000/api/v1',
    timeout: 8000
});

class Player {

    constructor(options = {}) {
        this.logger = options.logger || console;
        this.commandRouter = options.commandRouter;
    }

    // -----------------------------
    // TRACK
    // -----------------------------
    async playTrack(track) {

        if (!track || (!track.uri && !track.title)) {
            throw new PluginError('TRACK_NO_TITLE');
        }

        let item;

        if (track.uri) {
            // Opgeslagen uri = exact deze opname; geen zoekactie nodig.
            item = track;
            this.logger.info(`NFC Music: track via URI: ${track.uri}`);
        } else {
            this.logger.info(`NFC Music: searching track: ${track.artist || '?'} - ${track.title}`);
            const lists = await this.search(track.title);
            item = findTrack(lists, track);
            this.logger.info(`NFC Music: track found: ${item.uri}`);
        }

        const response = await api.post('/replaceAndPlay', {
            service: item.service || 'mpd',
            type: 'track',
            uri: item.uri,
            title: item.title,
            artist: item.artist,
            album: item.album,
            trackType: item.trackType
        });

        this.logger.info(`NFC Music: track started: HTTP ${response.status}`);
        return response.status === 200;
    }

    // fallback alias (oude compat)
    async playLocal(track) {
        return this.playTrack(track);
    }

    // -----------------------------
    // ALBUM
    // -----------------------------
    async playAlbum(data) {

        if (!data || !data.album) {
            throw new PluginError('ALBUM_NO_NAME');
        }

        this.logger.info(`NFC Music: searching album: ${data.artist || '?'} - ${data.album}`);

        const lists = await this.search(data.album);
        const albumItem = findAlbum(lists, data);

        this.logger.info(`NFC Music: album found: ${albumItem.uri}`);

        const response = await api.post('/replaceAndPlay', {
            service: albumItem.service || 'mpd',
            type: 'folder',
            uri: albumItem.uri
        });

        this.logger.info(`NFC Music: album started: HTTP ${response.status}`);
        return response.status === 200;
    }

    async search(query) {
        const response = await api.get('/search', { params: { query } });
        return (response.data && response.data.navigation && response.data.navigation.lists) || [];
    }

    // -----------------------------
    // PLAYLIST: Volumio's own route, the same as the play button on a playlist
    // in the web UI (reads /data/playlist/<name>, replaces the queue, plays).
    // -----------------------------
    async playPlaylist(data) {

        const name = String((data && data.name) || '').trim();
        const manager = this.commandRouter && this.commandRouter.playListManager;

        if (!name) {
            throw new PluginError('PLAYLIST_NO_NAME');
        }
        if (!manager) {
            throw new PluginError('CONTROLS_UNAVAILABLE');
        }

        // Only names that exist in the playlist folder: a name from tags.json is never
        // used as a path (no '../'), and a missing playlist does not stop the music.
        const names = (await manager.listPlaylist()) || [];
        if (!names.includes(name)) {
            throw new PluginError('PLAYLIST_NOT_FOUND', { name });
        }
        const content = (await manager.getPlaylistContent(name)) || [];
        if (content.length === 0) {
            throw new PluginError('PLAYLIST_EMPTY', { name });
        }

        this.logger.info(`NFC Music: starting playlist '${name}' (${content.length} track(s))`);
        const result = await this.commandRouter.playPlaylist(name);
        if (result && result.success === false) {
            throw new PluginError('PLAYLIST_NOT_FOUND', { name });
        }
        return true;
    }
}

module.exports = Player;