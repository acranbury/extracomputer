import {randomInt} from 'node:crypto';

const words = `
    acorn amber anchor apple apron arch arrow atlas
    badge baker bamboo barrel basil beacon berry birch
    blade bloom boat bolt branch brass breeze brick
    brook brush cabin cactus camel canoe cape cargo
    cedar chalk charm cherry chest chime clay cliff
    cloud clover coast cocoa comet coral crane creek
    crown crystal cube daisy dawn delta depot desert
    diamond dock dome dove dream drift drum dune
    dusk dust eagle earth echo ember engine fern
    field fig fire flame fleet flint flower flute
    foam forest fox frost fruit garden garnet gate
    gear gem ginger glass globe glow gold grain
    grape grass grove harbor harp hawk hazel herb
    hill honey horse hut ice iris island ivory
    jade jasper jazz jewel kettle kite kiwi lake
    lamp lantern lark lava leaf lemon lime linnet
    lotus maple marble marsh mast meadow melon mint
    mist moon moss motor mousse mule music nectar
    nest night north oak oasis ocean olive onyx
    opal orbit orchid otter owl paddle palm panda
    paper peach pear pearl pebble pepper petal pine
    plum pond poplar poppy prism pulse quartz quill
    rabbit radar rainbow raven reed reef relay ridge
    river robin rocket rose ruby rust sail sage
    sand satin scale scout seal seed shade shell
    shore silk silver slate snow solar south spark
    spice spruce star steam steel stone storm straw
    summit sun surf swan sword table talon tango
    temple thorn tide tiger tile timber torch tower
    trail train tree trout tulip tundra turtle valley
    vapor violet vista walnut water wave wheat wheel
    willow wing winter wolf wood wren yam zinc
`.trim().split(/\s+/);

export function newRoomCode(previous) {
    let code;
    do {
        code = Array.from({length: 3}, () => words[randomInt(words.length)]).join('-');
    } while (code === previous);
    return code;
}
