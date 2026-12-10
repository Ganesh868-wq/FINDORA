import type React from 'react';
import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Lock, Sparkles, Upload } from 'lucide-react';
import { ITEM_CATEGORIES, type ItemCategory } from '@/config/constants';
import type { AIItemAnalysis, ContactPreference, LocationSource, ReportKind } from '@/types/report';
import { createReportSchema } from '@/schemas';
import { useAuth } from '@/contexts/AuthContext';
import { useServices } from '@/contexts/ServicesContext';
import { useToast } from '@/contexts/ToastContext';
import { useGeolocation } from '@/hooks/useGeolocation';
import { toSafeUserError } from '@/utils/errors';
import { Button } from '@/components/ui/Button';
import { Card, Badge } from '@/components/ui/Card';
import { FormField, Input, Select, Textarea } from '@/components/ui/FormControls';
import { LostAndFoundMap, type LatLngPoint } from '@/components/maps/LostAndFoundMap';
import { LiveLocationControls } from '@/components/maps/LiveLocationControls';

const PRESET_ZONES = [
  { label: 'Main Campus Library', venueType: 'Library', lat: 37.4275, lng: -122.1697 },
  { label: 'Student Union Plaza', venueType: 'Campus Plaza', lat: 37.429, lng: -122.172 },
  { label: 'Transit Center Platform', venueType: 'Transit Station', lat: 37.4419, lng: -122.1645 },
  { label: 'International Airport Terminal B', venueType: 'Airport', lat: 37.6152, lng: -122.3899 },
  { label: 'Downtown Civic Mall', venueType: 'Shopping Mall', lat: 37.445, lng: -122.161 },
] as const;

export function ReportForm({ kind }: { kind: ReportKind }): React.ReactElement {
  const { session } = useAuth();
  const { ai, reports, storage } = useServices();
  const { notify } = useToast();
  const navigate = useNavigate();

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<ItemCategory>('electronics');
  const [description, setDescription] = useState('');
  const [brand, setBrand] = useState('');
  const [primaryColor, setPrimaryColor] = useState('');
  const [secondaryColor, setSecondaryColor] = useState('');
  const [featuresText, setFeaturesText] = useState('');
  const [eventDate, setEventDate] = useState(new Date().toISOString().slice(0, 10));
  const [areaLabel, setAreaLabel] = useState('Main Campus Library');
  const [venueType, setVenueType] = useState('Library');
  const [approxLat, setApproxLat] = useState(37.4275);
  const [approxLng, setApproxLng] = useState(-122.1697);
  const [accuracyMeters, setAccuracyMeters] = useState<number | undefined>(undefined);
  const [locationSource, setLocationSource] = useState<LocationSource>('preset');
  const [manualLocationTouched, setManualLocationTouched] = useState(false);
  const [locationConfirmed, setLocationConfirmed] = useState(false);
  const [hasSelectedLocation, setHasSelectedLocation] = useState(true);
  const applyNextLiveFixRef = useRef(false);

  const [contactPreference, setContactPreference] = useState<ContactPreference>('in_app_chat');
  const [handoverPreference, setHandoverPreference] = useState('');

  const [privateQuestion, setPrivateQuestion] = useState('');
  const [privateExpectedAnswer, setPrivateExpectedAnswer] = useState('');

  const [imageUrl, setImageUrl] = useState('');
  const [imageHash, setImageHash] = useState('');
  const [imageAlt, setImageAlt] = useState('');
  const [aiAnalysis, setAiAnalysis] = useState<AIItemAnalysis | undefined>(undefined);

  const [analyzing, setAnalyzing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const geolocation = useGeolocation({
    onLocationUpdate: (live) => {
      // Never silently overwrite a manually selected location unless user explicitly requested applying it
      if (applyNextLiveFixRef.current || (!manualLocationTouched && !hasSelectedLocation)) {
        applyNextLiveFixRef.current = false;
        setApproxLat(live.lat);
        setApproxLng(live.lng);
        setAccuracyMeters(live.accuracyMeters);
        setLocationSource('live_geolocation');
        setHasSelectedLocation(true);
        setLocationConfirmed(false);
      }
    },
  });

  const handlePresetZoneChange = (presetLabel: string): void => {
    const preset = PRESET_ZONES.find((z) => z.label === presetLabel);
    if (!preset) return;
    setAreaLabel(preset.label);
    setVenueType(preset.venueType);
    setApproxLat(preset.lat);
    setApproxLng(preset.lng);
    setAccuracyMeters(undefined);
    setLocationSource('preset');
    setManualLocationTouched(true);
    setLocationConfirmed(false);
    setHasSelectedLocation(true);
  };

  const handleMapPick = (coords: LatLngPoint): void => {
    setApproxLat(coords.lat);
    setApproxLng(coords.lng);
    setLocationSource('map_click');
    setManualLocationTouched(true);
    setLocationConfirmed(false);
    setHasSelectedLocation(true);
  };

  const handleUseCurrentLocation = (): void => {
    if (geolocation.coords) {
      setApproxLat(geolocation.coords.lat);
      setApproxLng(geolocation.coords.lng);
      setAccuracyMeters(geolocation.coords.accuracyMeters);
      setLocationSource('live_geolocation');
      setManualLocationTouched(false);
      setLocationConfirmed(false);
      setHasSelectedLocation(true);
      notify({
        title: 'Current location attached to report draft',
        description:
          'You can still adjust the pin manually on the map and confirm before submitting.',
        tone: 'info',
      });
      return;
    }
    applyNextLiveFixRef.current = true;
    geolocation.requestLiveLocation();
  };

  const handleConfirmLocation = (): void => {
    setLocationConfirmed(true);
    notify({
      title: 'Report location confirmed',
      description: `Pinned at ${approxLat.toFixed(4)}, ${approxLng.toFixed(4)}.`,
      tone: 'success',
    });
  };

  const handleClearLocation = (): void => {
    applyNextLiveFixRef.current = false;
    setManualLocationTouched(false);
    setLocationConfirmed(false);
    setHasSelectedLocation(false);
    setAccuracyMeters(undefined);
    setLocationSource('preset');
    setApproxLat(37.4275);
    setApproxLng(-122.1697);
  };

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = event.target.files?.[0];
    if (!file || !session) return;
    setUploading(true);
    setFormError(null);
    try {
      const uploaded = await storage.uploadReportImage(session.uid, file);
      setImageUrl(uploaded.url);
      setImageHash(uploaded.hash);
      if (!imageAlt) {
        setImageAlt(`Uploaded photo of ${title || 'reported item'}`);
      }
      notify({
        title: 'Image attached safely',
        description: 'File type and size validated (max 5 MB).',
        tone: 'success',
      });
    } catch (err) {
      const safe = toSafeUserError(err);
      setFormError(safe.userMessage);
    } finally {
      setUploading(false);
    }
  };

  const handleAnalyzeWithAI = async (): Promise<void> => {
    if (!title.trim() && !description.trim()) {
      setFormError('Enter an item title or brief description before running AI extraction.');
      return;
    }
    setAnalyzing(true);
    setFormError(null);
    try {
      const result = await ai.analyzeReport({
        title: title || 'Personal item',
        description: description || title,
        categoryHint: category,
        ...(primaryColor ? { colorHint: primaryColor } : {}),
        ...(brand ? { brandHint: brand } : {}),
        ...(imageUrl ? { imageUrl } : {}),
        ...(imageHash ? { imageHash } : {}),
      });
      setAiAnalysis(result);
      setCategory(result.detectedCategory);
      if (!primaryColor && result.detectedColors[0] && result.detectedColors[0] !== 'unspecified') {
        setPrimaryColor(result.detectedColors[0]);
      }
      if (!brand && result.detectedBrand) {
        setBrand(result.detectedBrand);
      }
      if (kind === 'found' && !privateQuestion && result.suggestedVerificationPrompts[0]) {
        setPrivateQuestion(result.suggestedVerificationPrompts[0]);
      }
      notify({
        title: result.cached ? 'Reused cached AI analysis' : 'AI analysis complete',
        description: `Detected ${result.detectedCategory.replace('_', ' ')} (${result.detectedColors.join(', ')}).`,
        tone: 'info',
      });
    } catch (err) {
      const safe = toSafeUserError(err);
      setFormError(safe.userMessage);
    } finally {
      setAnalyzing(false);
    }
  };

  const handleSubmit = async (e: React.SyntheticEvent): Promise<void> => {
    e.preventDefault();
    if (!session) {
      setFormError('Please sign in to submit a report.');
      return;
    }

    setFormError(null);
    setFieldErrors({});

    const distinctiveFeatures = featuresText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const payload = {
      kind,
      title,
      category,
      description,
      ...(brand.trim() ? { brand: brand.trim() } : {}),
      primaryColor,
      ...(secondaryColor.trim() ? { secondaryColor: secondaryColor.trim() } : {}),
      distinctiveFeatures,
      eventDate,
      location: {
        areaLabel,
        venueType,
        approxLat,
        approxLng,
        ...(accuracyMeters !== undefined ? { accuracyMeters } : {}),
        confirmedByUser: locationConfirmed,
        locationSource,
      },
      ...(imageUrl ? { imageUrl } : {}),
      ...(imageAlt ? { imageAlt } : {}),
      contactPreference,
      ...(handoverPreference.trim() ? { handoverPreference: handoverPreference.trim() } : {}),
      ...(kind === 'found' && privateQuestion.trim() && privateExpectedAnswer.trim()
        ? {
            privateVerification: {
              questions: [
                {
                  question: privateQuestion.trim(),
                  expectedAnswer: privateExpectedAnswer.trim(),
                },
              ],
            },
          }
        : {}),
      ...(aiAnalysis ? { aiAnalysis } : {}),
    };

    const parsed = createReportSchema.safeParse(payload);
    if (!parsed.success) {
      const nextErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path.join('.') || 'form';
        if (!nextErrors[key]) nextErrors[key] = issue.message;
      }
      setFieldErrors(nextErrors);
      setFormError(parsed.error.issues[0]?.message ?? 'Please review highlighted fields.');
      return;
    }

    setSubmitting(true);
    try {
      const created = await reports.createReport(session.uid, session.displayName, payload);
      notify({
        title: `${kind === 'lost' ? 'Lost' : 'Found'} report published`,
        description:
          created.status === 'matched'
            ? 'FINDORA matching engine already found candidate matches!'
            : 'We will notify you when matching candidates appear.',
        tone: 'success',
      });
      void navigate(`/reports/${created.id}`);
    } catch (err) {
      const safe = toSafeUserError(err);
      setFormError(safe.userMessage);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-6">
      {formError ? (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm font-medium text-rose-900"
        >
          {formError}
        </div>
      ) : null}

      <Card className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              1. Item Details &amp; Visual Evidence
            </h2>
            <p className="text-xs text-slate-600">
              Never include personal phone numbers, emails, or home street addresses.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={() => void handleAnalyzeWithAI()}
            loading={analyzing}
          >
            <Sparkles className="h-4 w-4 text-indigo-700" aria-hidden="true" />
            AI Auto-Extract Clues
          </Button>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <FormField
            id="report-title"
            label="Item Name / Short Title"
            required
            error={fieldErrors['title']}
          >
            {(aria) => (
              <Input
                {...aria}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={
                  kind === 'lost'
                    ? 'e.g., Sony Matte Black Headphones in Case'
                    : 'e.g., Found Black Sony Over-Ear Headphones'
                }
              />
            )}
          </FormField>

          <FormField id="report-category" label="Category" required error={fieldErrors['category']}>
            {(aria) => (
              <Select
                {...aria}
                value={category}
                onChange={(e) => setCategory(e.target.value as ItemCategory)}
              >
                {ITEM_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </Select>
            )}
          </FormField>
        </div>

        <FormField
          id="report-description"
          label="Detailed Description"
          hint="Describe shape, material, accessories, and context — keep hidden verification secrets private if you found the item."
          required
          error={fieldErrors['description']}
        >
          {(aria) => (
            <Textarea
              {...aria}
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Provide clear visual and contextual clues..."
            />
          )}
        </FormField>

        <div className="grid gap-4 sm:grid-cols-3">
          <FormField
            id="report-color"
            label="Primary Color"
            required
            error={fieldErrors['primaryColor']}
          >
            {(aria) => (
              <Input
                {...aria}
                value={primaryColor}
                onChange={(e) => setPrimaryColor(e.target.value)}
                placeholder="e.g., black, navy, silver"
              />
            )}
          </FormField>

          <FormField id="report-secondary-color" label="Secondary Color (Optional)">
            {(aria) => (
              <Input
                {...aria}
                value={secondaryColor}
                onChange={(e) => setSecondaryColor(e.target.value)}
                placeholder="e.g., gray, brown"
              />
            )}
          </FormField>

          <FormField id="report-brand" label="Brand / Make (Optional)">
            {(aria) => (
              <Input
                {...aria}
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                placeholder="e.g., Sony, Apple, Herschel"
              />
            )}
          </FormField>
        </div>

        <FormField
          id="report-features"
          label={
            kind === 'lost'
              ? 'Distinctive Characteristics (comma-separated)'
              : 'Visible Characteristics (comma-separated — keep hidden details secret below)'
          }
        >
          {(aria) => (
            <Input
              {...aria}
              value={featuresText}
              onChange={(e) => setFeaturesText(e.target.value)}
              placeholder="e.g., silver zipper pull, subtle corner scuff"
            />
          )}
        </FormField>

        <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4">
          <label htmlFor="report-image" className="block text-sm font-semibold text-slate-800">
            Item Photo (JPEG, PNG, or WebP · Max 5 MB)
          </label>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <label
              htmlFor="report-image"
              className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-100"
            >
              <Upload className="h-4 w-4" aria-hidden="true" />
              {uploading ? 'Validating & uploading...' : 'Choose Image File'}
            </label>
            <input
              id="report-image"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => {
                void handleFileChange(e);
              }}
              className="sr-only"
            />
            {imageUrl ? (
              <span className="text-xs font-medium text-emerald-800">Photo attached and ready</span>
            ) : (
              <span className="text-xs text-slate-600">Optional — strengthens visual matching</span>
            )}
          </div>
          {imageUrl ? (
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <img
                src={imageUrl}
                alt={imageAlt || 'Uploaded item preview'}
                className="h-40 w-full rounded-lg border border-slate-200 object-cover"
              />
              <FormField id="report-image-alt" label="Accessible Image Description (Alt Text)">
                {(aria) => (
                  <Input
                    {...aria}
                    value={imageAlt}
                    onChange={(e) => setImageAlt(e.target.value)}
                    placeholder="Describe what is visible in the photo"
                  />
                )}
              </FormField>
            </div>
          ) : null}
        </div>

        {aiAnalysis ? (
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-4 text-xs text-indigo-950">
            <p className="font-bold">AI Extraction Preview ({aiAnalysis.source})</p>
            <p className="mt-1">{aiAnalysis.publicSummary}</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {aiAnalysis.visualTags.map((tag) => (
                <Badge key={tag} tone="indigo">
                  {tag}
                </Badge>
              ))}
            </div>
          </div>
        ) : null}
      </Card>

      <Card className="space-y-4">
        <h2 className="text-lg font-bold text-slate-900">
          2. Approximate Location, Date &amp; Contact
        </h2>

        <div className="grid gap-4 md:grid-cols-3">
          <FormField
            id="report-date"
            label={kind === 'lost' ? 'Approximate Lost Date' : 'Found Date'}
            required
            error={fieldErrors['eventDate']}
          >
            {(aria) => (
              <Input
                {...aria}
                type="date"
                value={eventDate}
                onChange={(e) => setEventDate(e.target.value)}
              />
            )}
          </FormField>

          <FormField id="report-preset-zone" label="Quick Venue Zone">
            {(aria) => (
              <Select
                {...aria}
                value={areaLabel}
                onChange={(e) => handlePresetZoneChange(e.target.value)}
              >
                {PRESET_ZONES.map((z) => (
                  <option key={z.label} value={z.label}>
                    {z.label}
                  </option>
                ))}
              </Select>
            )}
          </FormField>

          <FormField id="report-contact" label="Safe Contact Preference">
            {(aria) => (
              <Select
                {...aria}
                value={contactPreference}
                onChange={(e) => setContactPreference(e.target.value as ContactPreference)}
              >
                <option value="in_app_chat">FINDORA Private In-App Chat</option>
                <option value="verified_campus_desk">Verified Campus Security Desk</option>
                <option value="public_venue_desk">Public Venue Lost &amp; Found Counter</option>
              </Select>
            )}
          </FormField>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <FormField
            id="report-area-label"
            label="Approximate Area Label"
            required
            error={fieldErrors['location.areaLabel']}
          >
            {(aria) => (
              <Input
                {...aria}
                value={areaLabel}
                onChange={(e) => setAreaLabel(e.target.value)}
                placeholder="e.g., Main Campus Library 2nd Floor"
              />
            )}
          </FormField>

          <FormField
            id="report-venue-type"
            label="Venue Type"
            required
            error={fieldErrors['location.venueType']}
          >
            {(aria) => (
              <Input
                {...aria}
                value={venueType}
                onChange={(e) => setVenueType(e.target.value)}
                placeholder="e.g., Library, Airport, Mall"
              />
            )}
          </FormField>
        </div>

        <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
          <LiveLocationControls
            geolocation={geolocation}
            mode="report"
            onApplyCurrentToReport={handleUseCurrentLocation}
            onConfirmLocation={handleConfirmLocation}
            onClearAll={handleClearLocation}
            locationConfirmed={locationConfirmed}
            manualOverrideActive={manualLocationTouched}
            hasSelectedLocation={hasSelectedLocation}
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-800">
              Interactive Location Picker (Click map to place or adjust report pin)
            </span>
            <span className="font-mono text-xs text-slate-600">
              {hasSelectedLocation
                ? `Selected: ${approxLat.toFixed(4)}, ${approxLng.toFixed(4)}${
                    accuracyMeters !== undefined ? ` (±${accuracyMeters} m)` : ''
                  }${locationConfirmed ? ' · Confirmed' : ''}`
                : 'No location pin selected'}
            </span>
          </div>
          <LostAndFoundMap
            selectionMode="picker"
            pickedLocation={hasSelectedLocation ? { lat: approxLat, lng: approxLng } : undefined}
            onPickLocation={handleMapPick}
            userLocation={geolocation.coords}
            heightClassName="h-56 sm:h-64"
            ariaLabel="Click on the map to pick or adjust the approximate item location"
          />
        </div>

        {kind === 'found' ? (
          <FormField
            id="report-handover"
            label="Safe Handover Preference"
            hint="Suggest a staffed public desk or well-lit venue counter."
          >
            {(aria) => (
              <Input
                {...aria}
                value={handoverPreference}
                onChange={(e) => setHandoverPreference(e.target.value)}
                placeholder="e.g., Student Union Lost & Found Desk, 9 AM - 5 PM"
              />
            )}
          </FormField>
        ) : null}
      </Card>

      {kind === 'found' ? (
        <Card className="space-y-4 border-indigo-200 bg-indigo-50/30">
          <div className="flex items-start gap-2.5">
            <Lock className="mt-0.5 h-5 w-5 shrink-0 text-indigo-700" aria-hidden="true" />
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                3. Private Ownership Verification Vault
              </h2>
              <p className="text-xs text-slate-700">
                The expected answer is stored privately and NEVER displayed publicly or returned to
                claimants.
              </p>
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <FormField
              id="private-question"
              label="Private Question for Potential Owners"
              hint="Ask about a sticker, inside content, lock-screen, or serial suffix."
            >
              {(aria) => (
                <Input
                  {...aria}
                  value={privateQuestion}
                  onChange={(e) => setPrivateQuestion(e.target.value)}
                  placeholder="e.g., What sticker is inside the case lid?"
                />
              )}
            </FormField>

            <FormField id="private-answer" label="Expected Answer (Stored Privately)">
              {(aria) => (
                <Input
                  {...aria}
                  value={privateExpectedAnswer}
                  onChange={(e) => setPrivateExpectedAnswer(e.target.value)}
                  placeholder="e.g., mountain sticker"
                />
              )}
            </FormField>
          </div>
        </Card>
      ) : null}

      <div className="flex items-center justify-end gap-3">
        <Button type="button" variant="outline" onClick={() => void navigate(-1)}>
          Cancel
        </Button>
        <Button type="submit" size="lg" loading={submitting}>
          {kind === 'lost'
            ? 'Publish Lost Report & Run AI Match'
            : 'Publish Found Report & Notify Matches'}
        </Button>
      </div>
    </form>
  );
}
