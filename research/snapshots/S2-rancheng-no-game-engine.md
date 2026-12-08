<!-- excerpt: https://rancheng.github.io/no-game-engine/
     fetched: 2026-12-08 (KST)
     note: short quotations of the passages this project relies on. Full text is not redistributed; fetch the URL.
     copyright remains with the publisher. -->

Musk, quoted in full: "The (much) smaller version of that in the car is a conditional mean-flow model, based on the recent sequence of Tesla Universal Vision Encoder features, which are the same ones that are plugged into the 3B encoder model that produces the driving actions."

Musk: "We fork off from these UVE features, then run a separate ~1B diffusion model. This takes in the previous reality-view generation with added noise and then denoises it to the current visualization."

Musk: "It then produces a small video chunk (8 images at 36 fps, at the resolution of the UI screen). This work is done by 1/2 of a TRIP engine every UVE frame at 18 hz and is spread over 4 cycles."

Musk on the hardware: after moving a tiny decoder into SRAM, "we only have half a TRIP out of three on SoC B ... TRIP basically only handles 8-bit int and has to run softmax in emulation mode in 28 steps."
