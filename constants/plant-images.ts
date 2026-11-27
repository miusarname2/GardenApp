export type PlantImageSource = number | { uri: string };

export interface PlantImageOption {
  id: string;
  labelKey: 'plantSettings.presetGarden' | 'plantSettings.presetMonstera';
  source: number;
}

export const PLANT_IMAGE_OPTIONS: PlantImageOption[] = [
  { id: 'garden', labelKey: 'plantSettings.presetGarden', source: require('../assets/images/unnamed.png') },
  { id: 'monstera', labelKey: 'plantSettings.presetMonstera', source: require('../assets/images/unnamed1.png') },
];

export function getPlantImageSource(image: string): PlantImageSource {
  const preset = PLANT_IMAGE_OPTIONS.find((option) => option.id === image);
  return preset ? preset.source : { uri: image };
}
