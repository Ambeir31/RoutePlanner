import run from '@phosphor-icons/core/assets/regular/person-simple-run.svg?raw';
import walk from '@phosphor-icons/core/assets/regular/person-simple-walk.svg?raw';
import road from '@phosphor-icons/core/assets/regular/person-simple-bike.svg?raw';
import gravel from '@phosphor-icons/core/assets/regular/mountains.svg?raw';
import loop from '@phosphor-icons/core/assets/regular/repeat.svg?raw';
import ab from '@phosphor-icons/core/assets/regular/arrow-right.svg?raw';
import locate from '@phosphor-icons/core/assets/regular/crosshair-simple.svg?raw';
import saved from '@phosphor-icons/core/assets/regular/clock-counter-clockwise.svg?raw';
import settings from '@phosphor-icons/core/assets/regular/sliders-horizontal.svg?raw';
import refresh from '@phosphor-icons/core/assets/regular/arrows-clockwise.svg?raw';
import garmin from '@phosphor-icons/core/assets/regular/watch.svg?raw';
import pin from '@phosphor-icons/core/assets/regular/map-pin.svg?raw';
import close from '@phosphor-icons/core/assets/regular/x.svg?raw';
import trash from '@phosphor-icons/core/assets/regular/trash.svg?raw';
import down from '@phosphor-icons/core/assets/regular/caret-down.svg?raw';

// Phosphor "regular" icons, inlined as raw SVG so they inherit the text colour.
const I = (svg: string) => <span class="svgi" aria-hidden="true" dangerouslySetInnerHTML={{ __html: svg }} />;
export const icons = {
  run: I(run),
  walk: I(walk),
  road: I(road),
  gravel: I(gravel),
  loop: I(loop),
  ab: I(ab),
  locate: I(locate),
  saved: I(saved),
  settings: I(settings),
  refresh: I(refresh),
  garmin: I(garmin),
  pin: I(pin),
  close: I(close),
  trash: I(trash),
  down: I(down),
};
export type IconName = keyof typeof icons;
