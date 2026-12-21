import { Config } from '@remotion/cli/config';

// Recordings and music live in the repo's demo/ folder, which is never committed.
Config.setPublicDir('../../demo');
Config.setVideoImageFormat('jpeg');
Config.setJpegQuality(92);
