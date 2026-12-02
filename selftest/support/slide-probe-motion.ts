

/** The probe rig's art, translated 40 units across one second: 13 frames at 12 fps. */
const SLIDE_MOTION = {
  spec: 'rigc-motion/1',
  archetype: 'static_probe',
  cut: 'static_probe',
  easings: {},
  animations: {
    slide: {
      duration: 1,
      loop: false,
      tracks: [
        {
          bone: 'block',
          property: 'translatex',
          keys: [
            { t: 0, v: [0] },
            { t: 1, v: [40] },
          ],
        },
      ],
    },
  },
};

export { SLIDE_MOTION };
