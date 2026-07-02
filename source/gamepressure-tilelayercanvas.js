"use strict";

L.TileLayer.Canvas = L.TileLayer.extend({
  _delays: {},
  _delaysForZoom: null,
  createCanvas: function createCanvas(tile, coords, done) {
    var err = void 0;
    var ctx = tile.getContext("2d");
    var doubleSize = this.options.doubleSize;

    var _getTileSize = this.getTileSize();

    var width = _getTileSize.x;
    var height = _getTileSize.y;

    tile.width = doubleSize ? width * 2 : width;
    tile.height = doubleSize ? height * 2 : height;

    var img = new Image();
    img.onload = function () {
      try {
        ctx.drawImage(img, 0, 0);
        tile.complete = true;
      } catch (e) {
        err = e;
      } finally {
        done(err, tile);
      }
    };
    var tileZoom = this._getZoomForUrl();
    img.src = isNaN(tileZoom) ? '' : this.getTileUrl(coords);
    img.crossOrigin = "anonymous";
  },
  createTile: function createTile(coords, done) {
    var _this = this;

    var timeout = this.options.timeout;
    var zoom = coords.z;

    var tile = document.createElement("canvas");

    if (timeout) {
      if (zoom !== this._delaysForZoom) {
        this._clearDelaysForZoom();
        this._delaysForZoom = zoom;
      }

      if (!this._delays[zoom]) this._delays[zoom] = [];

      this._delays[zoom].push(setTimeout(function () {
        _this.createCanvas(tile, coords, done);
      }, timeout));
    } else {
      this.createCanvas(tile, coords, done);
    }

    return tile;
  },
  _clearDelaysForZoom: function _clearDelaysForZoom() {
    var prevZoom = this._delaysForZoom;
    var delays = this._delays[prevZoom];

    if (!delays) return;

    delays.forEach(function (delay, index) {
      clearTimeout(delay);
      delete delays[index];
    });

    delete this._delays[prevZoom];
  }
});

L.tileLayer.canvas = function tileLayerCanvas(url, options) {
  return new L.TileLayer.Canvas(url, options);
};