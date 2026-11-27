import test from "node:test";
import assert from "node:assert/strict";
import {PRISM_SHAPES,GEM_PALETTES,normalizePrismAvatar,fittedPrismViewBox} from "../lib/prism-avatar.mjs";
test("avatar configuration accepts the supplied shapes and rejects unsafe or unbounded input",()=>{
 assert.equal(PRISM_SHAPES.length,19);assert.equal(GEM_PALETTES.length,9);
 for(const shape of PRISM_SHAPES)assert.equal(normalizePrismAvatar({shape:shape.id}).shape,shape.id);
 const value=normalizePrismAvatar({shape:"<script>",primary:"url(https://example.org)",speed:Infinity,depth:50,style:"bad"});assert.equal(value.shape,"diamond");assert.equal(value.primary,"#8b5cf6");assert.equal(value.depth,2);assert.equal(value.speed,1);assert.equal(value.style,"prism");assert.equal(normalizePrismAvatar(null),null);
});

test("compact avatars fit every silhouette to the frame without stretching or clipping",()=>{
 for(const shape of PRISM_SHAPES){const [x,y,w,h]=fittedPrismViewBox(shape).split(" ").map(Number);assert.equal(w,h);const coords=shape.silhouette.match(/-?\d+(?:\.\d+)?/g).map(Number);for(let i=0;i<coords.length;i+=2){assert.ok(coords[i]>=x&&coords[i]<=x+w);assert.ok(coords[i+1]>=y&&coords[i+1]<=y+h);}assert.ok(w<140);}
});
