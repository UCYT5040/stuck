import carImageURL from "./assets/car.png";
import personImageURL from "./assets/person_td.png";
import mainMusicURL from "./assets/music/shchedryk.wav";
import introMusicURL from "./assets/music/shchedryk_intro_loop.wav";
import { audio } from "./audio";
import { load } from "kontra";

export interface Images {
  car?: HTMLImageElement;
  person?: HTMLImageElement;
}

export interface AssetsRegistry {
  audio: {
    intro: boolean;
    main: boolean;
  };
  images: Images;
}

export class Assets implements AssetsRegistry {
  audio = { intro: false, main: false };
  images = { car: undefined, person: undefined } as Images;
  private gameAssetsPromise: Promise<void> | null = null;

  private loadGameAssets(): Promise<void> {
    if (this.gameAssetsPromise) {
      return this.gameAssetsPromise;
    }

    this.gameAssetsPromise = (async () => {
      try {
        const [[carImage, personImage]] = (await Promise.all([
          load(carImageURL, personImageURL) as Promise<
            [HTMLImageElement, HTMLImageElement]
          >,
          audio.loadTrack("main", mainMusicURL),
        ])) as [[HTMLImageElement, HTMLImageElement], AudioBuffer];
        this.images.car = carImage;
        this.images.person = personImage;
        this.audio.main = true;
      } catch (err) {
        this.gameAssetsPromise = null;
        throw err;
      }
    })();

    return this.gameAssetsPromise;
  }

  /* Whatever we ABSOLUTELY need to display this scene */
  async loadASAP(isIntro: boolean): Promise<void> {
    if (isIntro) {
      if (this.audio.intro) return;
      // All we need is the intro music
      await audio.loadTrack("intro", introMusicURL);
      this.audio.intro = true;
    } else {
      await this.loadGameAssets();
    }
  }

  /* This stuff can wait */
  async loadLazy(isIntro: boolean): Promise<void> {
    if (isIntro) {
      await this.loadGameAssets();
    }
    // Nothing lazy is needed at the moment
  }
}
