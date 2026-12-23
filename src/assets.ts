import appsImageURL from "./assets/apps.png";
import carImageURL from "./assets/car.png";
import personImageURL from "./assets/person_td.png";
import phoneImageURL from "./assets/phone.png";
import mainMusicURL from "./assets/music/shchedryk.wav";
import introMusicURL from "./assets/music/shchedryk_intro_loop.wav";
import { audio } from "./audio";
import { load } from "kontra";

export interface Images {
  car?: HTMLImageElement;
  person?: HTMLImageElement;
  phone?: HTMLImageElement;
  apps?: HTMLImageElement;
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
  images: Images = {};
  private gameAssetsPromise: Promise<void> | null = null;
  private phoneAssetsPromise: Promise<void> | null = null;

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

  private loadPhoneAssets(): Promise<void> {
    if (this.phoneAssetsPromise) {
      return this.phoneAssetsPromise;
    }

    this.phoneAssetsPromise = (async () => {
      try {
        const [phoneImage, appsImage] = (await load(
          phoneImageURL,
          appsImageURL,
        )) as [HTMLImageElement, HTMLImageElement];
        this.images.phone = phoneImage;
        this.images.apps = appsImage;
      } catch (err) {
        this.phoneAssetsPromise = null;
        throw err;
      }
    })();

    return this.phoneAssetsPromise;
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
      await Promise.all([this.loadGameAssets(), this.loadPhoneAssets()]);
    } else {
      await this.loadPhoneAssets();
    }
  }
}
