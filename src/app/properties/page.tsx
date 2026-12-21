'use client';
import { useLive } from '@/lib/live';
import {can} from '@/lib/permissions';

import React, { useState, useEffect, Suspense, useCallback } from 'react';
import { MediaPicker, InventoryMedia } from '@/components/properties/UnitMedia';
import { saveWithMedia, type MediaItem } from '@/lib/unit-upload';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { FileText as DocumentIcon } from 'lucide-react';

const SharePanel = dynamic(() => import('@/components/properties/SharePanel'), { ssr: false });
const Explorer = dynamic(() => import('@/components/properties/map/Explorer'), {
  ssr: false,
  loading: () => <div className="h-96 animate-pulse rounded-xl bg-muted" />,
});
const LocationEditor = dynamic(() => import('@/components/properties/map/LocationEditor'), {
  ssr: false,
});
import { Building, Project, ProjectStatus, PropertyUnit, UnitType } from '@/lib/types/crm';
import { crmService } from '@/lib/crm-service';
import { createClient } from '@/lib/api/database';
import { DashboardShell } from '@/components/layout/DashboardShell';
import { BookingModal } from '@/components/bookings/BookingModal';
import { ListingEditor, type Rep } from '@/components/properties/ListingEditor';
import { Button } from '@/components/ui/button';

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select';
import { toast } from 'sonner';
import {
  Bookmark,
  Building2,
  ChevronRight,
  LayoutGrid,
  Layers,
  Link2,
  List,
  LockKeyhole,
  MapPin,
  Maximize2,
  Pencil,
  Plus,
  Search,
  X,
} from 'lucide-react';

function PropertiesContent() {
  const [sharing, setSharing] = useState(false);
  const [picks, pick] = useState<string[]>([]);
  const [mode, setMode] = useState<'units' | 'projects' | 'map'>('units');
  const explore = mode === 'map';
  const [layout, setLayout] = useState<'grid' | 'list'>('grid');
  const [search, setSearch] = useState('');
  const [term, setTerm] = useState('');
  const [projectQuery, setProjectQuery] = useState('');
  const [total, setTotal] = useState(0);
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState(false);
  const [page, setPage] = useState(0);
  const pageSize = 24;
  useEffect(() => {
    const timer = setTimeout(() => {
      setPage(0);
      setTerm(search.trim());
    }, 250);
    return () => clearTimeout(timer);
  }, [search]);
  const [listingId, setListingId] = useState('');
  const live = useLive('inventory');
  const [revision, setRevision] = useState(0);
  const [reps, setReps] = useState<Rep[]>([]);
  const [editing, setEditing] = useState<PropertyUnit>();
  const [canCreateProperty, setCanCreateProperty] = useState(false);
  const [editableProjects, setEditableProjects] = useState(new Set<string>());
  useEffect(() => {
    const client = createClient();
    if (!client) return;
    const controller = new AbortController();
    void client.auth.getSession().then(async ({ data }) => {
      if (!data.session || controller.signal.aborted) return;
      const [profile, grants] = await Promise.all([
        client
          .from('profiles')
          .select('role')
          .eq('id', data.session.user.id)
          .abortSignal(controller.signal)
          .maybeSingle(),
        client
          .from('map_project_access')
          .select('project_id')
          .eq('can_edit', true)
          .abortSignal(controller.signal),
      ]);
      if (!controller.signal.aborted && profile.data?.role === 'admin') {
        setEditableProjects(
          new Set(grants.data?.map((row: { project_id: string }) => row.project_id)),
        );
        if (grants.data?.length) setCanCreateProperty(true);
        else {
          const director = await client.rpc('team_director').abortSignal(controller.signal);
          if (controller.signal.aborted) return;
          setCanCreateProperty(director.data === true);
        }
        const { data } = await client.rpc('listing_reps').abortSignal(controller.signal);
        if (data && !controller.signal.aborted) setReps(data);
      }
    });
    return () => controller.abort();
  }, [live]);
  const [projects, setProjects] = useState<
    (Project & { building_count: number; unit_count: number })[]
  >([]);
  const [buildings, setBuildings] = useState<Building[]>([]);
  const [units, setUnits] = useState<PropertyUnit[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string>('All');
  const [statusFilter, setStatusFilter] = useState<'All' | 'Available' | 'Booked'>('All');
  const [typeFilter, setTypeFilter] = useState<string>('All');
  const [isAddPropertyModalOpen, setIsAddPropertyModalOpen] = useState(false);
  const [propertyName, setPropertyName] = useState('');
  const [propertyLocation, setPropertyLocation] = useState('');
  const [propertyCity, setPropertyCity] = useState('');
  const [propertyStatus, setPropertyStatus] = useState<ProjectStatus>('Under Construction');
  const [propertyBuildingName, setPropertyBuildingName] = useState('');
  const [propertyTotalFloors, setPropertyTotalFloors] = useState('');
  const [isCreatingProperty, setIsCreatingProperty] = useState(false);
  const [isAddUnitModalOpen, setIsAddUnitModalOpen] = useState(false);
  const [projectMedia, setProjectMedia] = useState<MediaItem[]>([]);
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [progress, setProgress] = useState('');
  const [addProjectId, setAddProjectId] = useState('');
  const [addBuildingId, setAddBuildingId] = useState('');
  const [unitNumber, setUnitNumber] = useState('');
  const [unitType, setUnitType] = useState<UnitType>('2BHK');
  const [unitFloor, setUnitFloor] = useState('');
  const [unitArea, setUnitArea] = useState('');
  const [unitPrice, setUnitPrice] = useState('');
  const [isCreatingUnit, setIsCreatingUnit] = useState(false);

  // Modals
  const [isBookingModalOpen, setIsBookingModalOpen] = useState(false);
  const [selectedUnitForBooking, setSelectedUnitForBooking] = useState<PropertyUnit | null>(null);

  const [more, setMore] = useState(false);
  const currentLoad = React.useRef(0);
  const loadDirectory = useCallback(async () => {
    const [p, b] = await Promise.all([crmService.getProjects(), crmService.getBuildings()]);
    setProjects(p);
    setBuildings(b);
  }, []);
  const loadProperties = useCallback(
    async (refresh = true) => {
      const revision = ++currentLoad.current;
      setBusy(true);
      setFailed(false);
      try {
        const [uList] = await Promise.all([
          crmService.getUnits({
            projectId: selectedProjectId,
            status: statusFilter,
            type: typeFilter,
            search: term,
            offset: page * pageSize,
            limit: pageSize,
            onCount: (n) => {
              if (revision === currentLoad.current) {
                setTotal(n);
                setMore(n > (page + 1) * pageSize);
                if (n <= page * pageSize && page > 0)
                  setPage(Math.max(0, Math.ceil(n / pageSize) - 1));
              }
            },
          }),
          refresh ? loadDirectory() : null,
        ]);
        if (revision === currentLoad.current) setUnits(uList);
      } catch {
        if (revision === currentLoad.current) setFailed(true);
      } finally {
        if (revision === currentLoad.current) setBusy(false);
      }
    },
    [selectedProjectId, statusFilter, typeFilter, page, term, loadDirectory],
  );

  useEffect(() => {
    void Promise.resolve().then(loadDirectory);
  }, [loadDirectory, live]);
  useEffect(() => {
    void Promise.resolve().then(() => loadProperties(false));
  }, [loadProperties, live]);

  function resetFilters(project = 'All') {
    setPage(0);
    setSearch('');
    setTerm('');
    setSelectedProjectId(project);
    setStatusFilter('All');
    setTypeFilter('All');
  }
  function changePage(n: number) {
    setPage(n);
    window.scrollTo({ top: 0 });
  }
  const filtered =
    !!search || selectedProjectId !== 'All' || typeFilter !== 'All' || statusFilter !== 'All';
  const visibleProjects = projects.filter((p) =>
    [p.name, p.location, p.city]
      .join(' ')
      .toLowerCase()
      .includes(projectQuery.trim().toLowerCase()),
  );

  const handleBookUnit = (unit: PropertyUnit) => {
    setSelectedUnitForBooking(unit);
    setIsBookingModalOpen(true);
  };

  const getProjectName = (projectId: string) =>
    projectId === 'All'
      ? 'All Projects'
      : projects.find((project) => project.id === projectId)?.name || 'All Projects';

  const resetAddUnitForm = () => {
    setMedia([]);
    setUnitNumber('');
    setUnitType('2BHK');
    setUnitFloor('');
    setUnitArea('');
    setUnitPrice('');
  };

  const resetAddPropertyForm = () => {
    setProjectMedia([]);
    setPropertyName('');
    setPropertyLocation('');
    setPropertyCity('');
    setPropertyStatus('Under Construction');
    setPropertyBuildingName('Main building');
    setPropertyTotalFloors('1');
  };

  const handleCreateProperty = async (event: React.FormEvent) => {
    event.preventDefault();
    const totalFloors = Number(propertyTotalFloors);

    if (
      !propertyName.trim() ||
      !propertyLocation.trim() ||
      !propertyCity.trim() ||
      !propertyBuildingName.trim() ||
      totalFloors <= 0
    ) {
      toast.error('Please enter valid property details.');
      return;
    }

    setIsCreatingProperty(true);
    try {
      const created = await saveWithMedia(
        projectMedia,
        [],
        crmService.getCurrentUser().id,
        setProgress,
        (files) =>
          crmService.createProject({
            media: files,
            name: propertyName.trim(),
            location: propertyLocation.trim(),
            city: propertyCity.trim(),
            status: propertyStatus,
            buildingName: propertyBuildingName.trim(),
            totalFloors,
          }),
      );
      if (createClient()) setEditableProjects((previous) => new Set([...previous, created.id]));
      resetFilters(created.id);
      setMode('units');
      toast.success('Property added. Select Add Unit to list a unit here.');
      setIsAddPropertyModalOpen(false);
      resetAddPropertyForm();
      await loadProperties();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to add property.';
      toast.error(message);
    } finally {
      setIsCreatingProperty(false);
    }
  };

  const openAddUnitModal = () => {
    const initialProjectId = editableProjects.has(selectedProjectId)
      ? selectedProjectId
      : projects.find((p) => editableProjects.has(p.id))?.id || projects[0]?.id || '';
    const firstBuilding = buildings.find((building) => building.project_id === initialProjectId);
    setAddProjectId(initialProjectId || firstBuilding?.project_id || '');
    setAddBuildingId(firstBuilding?.id || '');
    resetAddUnitForm();
    setIsAddUnitModalOpen(true);
  };

  const handleAddProjectChange = (projectId: string) => {
    setAddProjectId(projectId);
    setAddBuildingId(buildings.find((building) => building.project_id === projectId)?.id || '');
  };

  const handleCreateUnit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const floor = Number(unitFloor);
    const area = Number(unitArea);
    const price = Number(unitPrice);

    if (!addBuildingId || !unitNumber.trim() || floor <= 0 || area <= 0 || price <= 0) {
      toast.error('Please enter valid unit details.');
      return;
    }

    setIsCreatingUnit(true);
    const locate =
      editableProjects.has(addProjectId) && new FormData(event.currentTarget).has('locate');
    try {
      const created = await saveWithMedia(media, [], addProjectId, setProgress, (files) =>
        crmService.createUnit({
          media: files,
          building_id: addBuildingId,
          unit_number: unitNumber.trim(),
          type: unitType,
          floor,
          area_sqft: area,
          price,
        }),
      );
      toast.success('Unit added successfully.');
      if (locate) setEditing(created);
      setIsAddUnitModalOpen(false);
      resetAddUnitForm();
      await loadProperties();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to add unit.';
      toast.error(message);
    } finally {
      setIsCreatingUnit(false);
    }
  };

  const addUnitBuildings = buildings.filter((building) => building.project_id === addProjectId);

  const inventoryActions = (
    <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap w-full sm:w-auto">
      <Button
        onClick={() => {
          resetAddPropertyForm();
          setIsAddPropertyModalOpen(true);
        }}
        variant="outline"
        size="sm"
        className="h-9 rounded-full border-border bg-card px-4 font-semibold text-xs flex-1 sm:flex-none items-center justify-center gap-1.5 shadow-2xs flex whitespace-nowrap"
      >
        <Plus className="h-3.5 w-3.5" />
        Add Property
      </Button>
      <Button
        disabled={!editableProjects.size || !buildings.some(b => editableProjects.has(b.project_id))}
        onClick={openAddUnitModal}
        size="sm"
        className="h-9 rounded-full bg-primary text-primary-foreground px-4 font-semibold text-xs flex-1 sm:flex-none items-center justify-center gap-1.5 shadow-2xs flex whitespace-nowrap"
      >
        <Plus className="h-3.5 w-3.5" />
        Add Unit
      </Button>
    </div>
  );

  return (
    <DashboardShell
      title="Inventory & Units"
      subtitle="Manage listings, availability and reservations."
    >
      <div className="space-y-5 sm:space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <nav
            aria-label="Inventory views"
            className="inline-flex rounded-xl border bg-card p-1 shadow-xs"
          >
            {(
              [
                ['units', 'Units', LayoutGrid],
                ['projects', 'Projects', Building2],
                ['map', 'Map', MapPin],
              ] as const
            ).map(([key, label, Icon]) => (
              <button
                key={key}
                aria-pressed={key === mode}
                onClick={() => setMode(key)}
                className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground hover:bg-muted aria-pressed:bg-primary aria-pressed:text-primary-foreground"
              >
                <Icon size={16} />
                {label}
              </button>
            ))}
          </nav>
          <div className="flex flex-wrap items-center gap-2">
            {can('share')&&!explore && (
              <Button variant="outline" className="rounded-full" onClick={() => setSharing(true)}>
                <Link2 size={16} />
                Client links {picks.length > 0 && '(' + picks.length + ')'}
              </Button>
            )}
            {!explore && canCreateProperty && inventoryActions}
          </div>
        </div>

        {sharing && (
          <SharePanel ids={picks} clear={() => pick([])} close={() => setSharing(false)} />
        )}
        {listingId && (
          <ListingEditor
            id={listingId}
            close={() => setListingId('')}
            saved={() => {
              setListingId('');
              setRevision((v) => v + 1);
              void loadProperties();
            }}
            locate={(unit) => {
              setListingId('');
              setEditing(unit);
            }}
          />
        )}
        {editing && (
          <LocationEditor
            unit={editing}
            close={() => {
              setEditing(undefined);
              setRevision((v) => v + 1);
              void loadProperties();
            }}
          />
        )}
        {explore ? (
          <Explorer edit={setListingId} editable={editableProjects} revision={revision + live} />
        ) : mode === 'projects' ? (
          <section className="overflow-hidden rounded-2xl border bg-card shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 p-4">
              <h2 className="font-semibold">
                Projects <span className="ml-1 text-muted-foreground">{projects.length}</span>
              </h2>
              <label className="relative w-full sm:w-72">
                <Search size={16} className="absolute left-3 top-3 text-muted-foreground" />
                <input
                  aria-label="Search projects"
                  className="h-10 w-full rounded-xl border bg-background pl-9 text-sm"
                  placeholder="Search projects or areas"
                  value={projectQuery}
                  onChange={(e) => setProjectQuery(e.target.value)}
                />
              </label>
            </div>
            {visibleProjects.map((p) => (
              <div
                key={p.id}
                className="flex items-center gap-3 border-t p-3 transition-colors hover:bg-muted/40 sm:gap-5 sm:p-4"
              >
                <div className="size-16 shrink-0 overflow-hidden rounded-xl bg-muted sm:h-20 sm:w-32">
                  {p.media_cover ? (
                    <InventoryMedia id={p.id} title={p.name} cover={p.media_cover} project />
                  ) : p.featured_image === '/karachi-demo.webp' ? (
                    <div
                      className="size-full bg-cover bg-center"
                      style={{ backgroundImage: 'url(/karachi-demo.webp)' }}
                    />
                  ) : (
                    <div className="grid size-full place-items-center bg-primary/5 text-primary">
                      <Building2 />
                    </div>
                  )}
                </div>
                <button
                  className="flex min-w-0 flex-1 items-center gap-3 text-left"
                  onClick={() => {
                    resetFilters(p.id);
                    setMode('units');
                  }}
                >
                  <div className="min-w-0 flex-1">
                    <h3 className="text-sm font-semibold sm:text-base">{p.name}</h3>
                    <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                      <MapPin size={14} />
                      {p.location}
                      {p.city && !p.location.includes(p.city) ? ', ' + p.city : ''}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground lg:hidden">
                      {p.status} · {p.unit_count} units
                    </p>
                  </div>
                  <span className="hidden rounded-full bg-muted px-3 py-1 text-xs lg:block">
                    {p.status}
                  </span>
                  <div className="hidden w-28 text-right lg:block">
                    <strong className="text-sm">{p.unit_count} units</strong>
                    <p className="text-xs text-muted-foreground">
                      {p.building_count} {p.building_count === 1 ? 'building' : 'buildings'}
                    </p>
                  </div>
                  <ChevronRight size={18} className="shrink-0 text-muted-foreground" />
                </button>
              </div>
            ))}
            {!visibleProjects.length && (
              <p className="p-10 text-center text-sm text-muted-foreground">
                {busy ? 'Loading projects…' : 'No matching projects'}
              </p>
            )}
          </section>
        ) : (
          <section className="@container space-y-4">
            <div className="flex flex-wrap items-center gap-2 rounded-2xl border bg-card p-3 shadow-xs">
              <label className="relative w-full @3xl:w-auto @3xl:flex-1">
                <Search size={17} className="absolute left-3 top-3 text-muted-foreground" />
                <input
                  type="search"
                  aria-label="Search units"
                  placeholder="Search listing or unit number"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="h-10 w-full rounded-xl border bg-background pl-9 pr-2 text-sm focus:outline-primary"
                />
              </label>
              <div className="w-full @xl:w-52">
                <Select
                  value={selectedProjectId}
                  onValueChange={(v) => {
                    if (v) {
                      setSelectedProjectId(v);
                      setPage(0);
                    }
                  }}
                >
                  <SelectTrigger aria-label="Project" className="w-full rounded-xl">
                    <span className="truncate">{getProjectName(selectedProjectId)}</span>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="All">All projects</SelectItem>
                    {projects.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="min-w-0 flex-1 @xl:flex-none @xl:w-36">
                <Select
                  value={statusFilter}
                  onValueChange={(v) => {
                    if (v) {
                      setPage(0);
                      setStatusFilter(v as typeof statusFilter);
                    }
                  }}
                >
                  <SelectTrigger aria-label="Availability" className="w-full rounded-xl">
                    {statusFilter === 'All' ? 'All statuses' : statusFilter}
                  </SelectTrigger>
                  <SelectContent>
                    {['All', 'Available', 'Booked'].map((x) => (
                      <SelectItem key={x} value={x}>
                        {x === 'All' ? 'All statuses' : x}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="min-w-0 flex-1 @xl:flex-none @xl:w-36">
                <Select
                  value={typeFilter}
                  onValueChange={(v) => {
                    if (v) {
                      setPage(0);
                      setTypeFilter(v);
                    }
                  }}
                >
                  <SelectTrigger aria-label="Unit type" className="w-full rounded-xl">
                    {typeFilter === 'All' ? 'All types' : typeFilter}
                  </SelectTrigger>
                  <SelectContent>
                    {['All', 'Studio', '1BHK', '2BHK', '3BHK', '4BHK', 'Villa', 'Penthouse'].map(
                      (x) => (
                        <SelectItem value={x} key={x}>
                          {x === 'All' ? 'All types' : x}
                        </SelectItem>
                      ),
                    )}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3 text-sm">
                <strong aria-live="polite">
                  {busy
                    ? 'Loading units…'
                    : failed
                      ? 'Units unavailable'
                      : total + ' ' + (total === 1 ? 'unit' : 'units')}
                </strong>
                {filtered && (
                  <button
                    onClick={() => resetFilters()}
                    className="flex items-center gap-1 text-xs text-primary hover:underline"
                  >
                    <X size={14} />
                    Clear filters
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                {total > pageSize && (
                  <span className="text-xs text-muted-foreground">
                    {page * pageSize + 1}–{page * pageSize + units.length} of {total}
                  </span>
                )}
                <div className="flex gap-1 rounded-xl border bg-card p-1">
                  {(
                    [
                      ['grid', LayoutGrid],
                      ['list', List],
                    ] as const
                  ).map(([key, Icon]) => (
                    <button
                      key={key}
                      aria-label={key === 'grid' ? 'Grid view' : 'List view'}
                      aria-pressed={layout === key}
                      onClick={() => setLayout(key)}
                      className="rounded-lg px-2.5 py-1.5 text-muted-foreground hover:bg-muted aria-pressed:bg-primary aria-pressed:text-primary-foreground"
                    >
                      <Icon size={16} />
                    </button>
                  ))}
                </div>
              </div>
            </div>
            {failed ? (
              <div className="rounded-xl border bg-card p-8 text-center">
                <Button variant="outline" onClick={() => void loadProperties()}>
                  Retry loading inventory
                </Button>
              </div>
            ) : !units.length && !busy ? (
              <div className="rounded-2xl border bg-card px-5 py-12 text-center">
                <Building2 className="mx-auto mb-3 text-muted-foreground" />
                <h3 className="font-medium">No units found</h3>
                <p className="my-2 text-sm text-muted-foreground">
                  {filtered
                    ? canCreateProperty && editableProjects.has(selectedProjectId) && !term && statusFilter==='All' && typeFilter==='All'
                      ? 'Select Add Unit to list the first unit in this property.'
                      : 'Try another project or clear your filters.'
                    : canCreateProperty
                      ? editableProjects.size ? 'Select Add Unit to enter a unit number, size and price.' : 'Start with Add Property. Then add a unit to list it for sale.'
                      : 'There are no units assigned to this workspace yet.'}
                </p>
                {filtered && (
                  <Button variant="outline" onClick={() => resetFilters()}>
                    Show all units
                  </Button>
                )}
              </div>
            ) : (
              <div
                aria-busy={busy}
                className={
                  layout === 'grid'
                    ? 'grid grid-cols-[repeat(auto-fill,minmax(min(100%,17rem),1fr))] gap-4'
                    : 'grid gap-3'
                }
              >
                {busy
                  ? Array.from({ length: 6 }, (_, i) => (
                      <div
                        key={i}
                        className={
                          'animate-pulse rounded-2xl border bg-card ' +
                          (layout === 'grid' ? 'h-80' : 'h-32')
                        }
                      />
                    ))
                  : units.map((unit) => {
                      const booked = unit.status === 'Booked',
                        selected = picks.includes(unit.id),
                        editable = editableProjects.has(unit.building?.project_id ?? '');
                      const project = unit.building?.project;
                      const title = unit.listing_name || project?.name || unit.unit_number;
                      const agent =
                        reps.find((r) => r.rep_id === unit.assigned_to)?.rep_name ??
                        (unit.assigned_to === crmService.getCurrentUser()?.id
                          ? crmService.getCurrentUser()?.full_name
                          : undefined);
                      const list = layout === 'list';
                      return (
                        <article
                          key={unit.id}
                          className={
                            'group relative flex min-w-0 flex-col overflow-hidden rounded-2xl border bg-card shadow-xs transition hover:border-primary/35 hover:shadow-md ' +
                            (selected ? 'ring-2 ring-primary ' : '') +
                            (list ? '@2xl:flex-row' : '')
                          }
                        >
                          <div
                            className={
                              'relative shrink-0 overflow-hidden bg-muted ' +
                              (list
                                ? 'h-32 @2xl:h-auto @2xl:w-48 @2xl:[&>button:first-child]:absolute @2xl:[&>button:first-child]:inset-0'
                                : 'aspect-[2/1]')
                            }
                          >
                            {unit.media_cover ? (
                              <InventoryMedia id={unit.id} title={title} cover={unit.media_cover} />
                            ) : project?.featured_image === '/karachi-demo.webp' ? (
                              <div
                                className="absolute inset-0 bg-cover bg-center"
                                style={{ backgroundImage: 'url(/karachi-demo.webp)' }}
                              />
                            ) : (
                              <div className="absolute inset-0 grid place-items-center bg-primary/5 text-primary/50">
                                <Building2 size={36} />
                              </div>
                            )}
                            <span
                              className={
                                'pointer-events-none absolute left-3 top-3 flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold shadow-sm ' +
                                (booked ? 'bg-slate-800 text-white' : 'bg-white text-emerald-800')
                              }
                            >
                              <span
                                className={
                                  'size-1.5 rounded-full ' +
                                  (booked ? 'bg-slate-300' : 'bg-emerald-500')
                                }
                              />
                              {unit.status}
                            </span>
                            {can('share')&&!booked && (
                              <button
                                aria-label={'Shortlist ' + unit.unit_number}
                                title={
                                  selected ? 'Remove from shortlist' : 'Add to client shortlist'
                                }
                                aria-pressed={selected}
                                disabled={!selected && picks.length >= 10}
                                onClick={() =>
                                  pick(
                                    selected
                                      ? picks.filter((id) => id !== unit.id)
                                      : [...picks, unit.id],
                                  )
                                }
                                className="absolute right-3 top-3 grid size-8 place-items-center rounded-full bg-white text-slate-800 shadow-sm aria-pressed:bg-primary aria-pressed:text-primary-foreground disabled:opacity-50"
                              >
                                <Bookmark size={16} fill={selected ? 'currentColor' : 'none'} />
                              </button>
                            )}
                          </div>
                          <div
                            className={
                              'flex min-w-0 flex-1 flex-col gap-3 p-4 ' +
                              (list ? '@3xl:flex-row @3xl:items-center @3xl:gap-5' : '')
                            }
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-baseline gap-1.5 font-semibold text-primary">
                                <span className="text-xs">
                                  {unit.unit_locations?.currency ?? 'USD'}
                                </span>
                                <span className="text-xl tabular-nums">
                                  {Number(unit.price).toLocaleString('en-US')}
                                </span>
                                {unit.unit_locations?.purpose && (
                                  <span className="ml-auto rounded-md bg-muted px-2 py-1 text-[11px] font-medium text-muted-foreground">
                                    {unit.unit_locations.purpose === 'Rent'
                                      ? 'For rent'
                                      : 'For sale'}
                                  </span>
                                )}
                              </div>
                              <h3 className="mt-1 line-clamp-2 text-sm font-semibold" title={title}>
                                {title}
                              </h3>
                              <p className="mt-1 truncate text-xs text-muted-foreground">
                                {unit.unit_number} · {unit.building?.name}
                                {project?.name &&
                                  !title.includes(project.name.replace(/^Karachi Demo · /, '')) &&
                                  ' · ' + project.name.replace(/^Karachi Demo · /, '')}
                              </p>
                              <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                                <span className="flex items-center gap-1">
                                  <Building2 size={14} />
                                  {unit.type}
                                </span>
                                <span className="flex items-center gap-1">
                                  <Maximize2 size={14} />
                                  {Number(unit.area_sqft).toLocaleString()} sqft
                                </span>
                                <span className="flex items-center gap-1">
                                  <Layers size={14} />
                                  Floor {unit.floor}
                                </span>
                              </div>
                            </div>
                            <div
                              className={
                                'flex flex-wrap items-center gap-1.5 border-t pt-3 ' +
                                (list ? '@3xl:max-w-56 @3xl:border-0 @3xl:pt-0' : '')
                              }
                            >
                              {(editable || agent) && (
                                <span
                                  className={
                                    'min-w-0 truncate text-xs text-muted-foreground ' +
                                    (list ? '@3xl:w-full ' : '') +
                                    'flex-1 basis-16'
                                  }
                                  title={agent}
                                >
                                  {agent ?? (unit.assigned_to ? 'Assigned' : 'Unassigned')}
                                </span>
                              )}
                              {can('documents')&&<Link href={'/documents?kind=Unit&target='+unit.id} prefetch={false}
                                className="rounded-lg p-1.5 hover:bg-muted" title="Documents"
                                aria-label={'Documents for '+unit.unit_number}>
                                <DocumentIcon size={16} />
                              </Link>}
                              {editable && (
                                <>
                                  <Button
                                    size="icon-sm"
                                    variant="ghost"
                                    title="Edit listing"
                                    aria-label={'Edit listing ' + unit.unit_number}
                                    onClick={() => setListingId(unit.id)}
                                  >
                                    <Pencil size={15} />
                                  </Button>
                                  <Button
                                    size="icon-sm"
                                    variant="ghost"
                                    title="Edit location"
                                    aria-label={'Edit map listing ' + unit.unit_number}
                                    onClick={() => setEditing(unit)}
                                  >
                                    <MapPin size={16} />
                                  </Button>
                                </>
                              )}
                              {booked ? (
                                <span className="ml-auto flex items-center gap-1 text-xs text-muted-foreground">
                                  <LockKeyhole size={13} />
                                  Reserved
                                </span>
                              ) : (
                                <Button
                                  size="sm"
                                  className="ml-auto rounded-lg px-4"
                                  disabled={!can('book')} onClick={() => handleBookUnit(unit)}
                                >
                                  Book
                                </Button>
                              )}
                            </div>
                          </div>
                        </article>
                      );
                    })}
              </div>
            )}
            {total > pageSize && (
              <div className="flex items-center justify-center gap-3 pb-14 text-sm">
                <Button
                  variant="outline"
                  disabled={!page || busy}
                  onClick={() => changePage(page - 1)}
                >
                  Previous
                </Button>
                Page {page + 1} of {Math.ceil(total / pageSize)}
                <Button
                  variant="outline"
                  disabled={!more || busy}
                  onClick={() => changePage(page + 1)}
                >
                  Next
                </Button>
              </div>
            )}
          </section>
        )}
      </div>

      {/* Booking Modal */}
      <BookingModal
        isOpen={isBookingModalOpen}
        onClose={() => {
          setIsBookingModalOpen(false);
          setSelectedUnitForBooking(null);
        }}
        defaultUnitId={selectedUnitForBooking?.id}
        onBookingSuccess={() => loadProperties()}
      />

      <Dialog
        open={isAddPropertyModalOpen}
        onOpenChange={(open) => !open && !isCreatingProperty && setIsAddPropertyModalOpen(false)}
      >
        <DialogContent className="sm:max-w-[560px] w-[calc(100vw-2rem)] max-h-[90dvh] overflow-y-auto p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle>Add Property</DialogTitle>
            <DialogDescription>
              Create a new project card with its first tower or phase.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreateProperty} className="min-w-0 space-y-4">
            <fieldset disabled={isCreatingProperty} className="min-w-0 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="propertyName" className="text-xs">
                    Property Name
                  </Label>
                  <Input
                    id="propertyName"
                    value={propertyName}
                    onChange={(event) => setPropertyName(event.target.value)}
                    placeholder="Emerald Eco Villas"
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs">Status</Label>
                  <Select
                    value={propertyStatus}
                    onValueChange={(val) => {
                      if (val) setPropertyStatus(val as ProjectStatus);
                    }}
                  >
                    <SelectTrigger className="w-full bg-muted/30">
                      <span className="truncate text-left">{propertyStatus}</span>
                    </SelectTrigger>
                    <SelectContent>
                      {['Planning', 'Under Construction', 'Ready to Move', 'Sold Out'].map(
                        (status) => (
                          <SelectItem key={status} value={status}>
                            {status}
                          </SelectItem>
                        ),
                      )}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="propertyLocation" className="text-xs">
                    Address / Location
                  </Label>
                  <Input
                    id="propertyLocation"
                    value={propertyLocation}
                    onChange={(event) => setPropertyLocation(event.target.value)}
                    placeholder="12 Greenwood Valley"
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="propertyCity" className="text-xs">
                    City / Area
                  </Label>
                  <Input
                    id="propertyCity"
                    value={propertyCity}
                    onChange={(event) => setPropertyCity(event.target.value)}
                    placeholder="Suburbs"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="propertyBuildingName" className="text-xs">
                    First Tower / Phase
                  </Label>
                  <Input
                    id="propertyBuildingName"
                    value={propertyBuildingName}
                    onChange={(event) => setPropertyBuildingName(event.target.value)}
                    placeholder="Phase 1"
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="propertyTotalFloors" className="text-xs">
                    Total Floors
                  </Label>
                  <Input
                    id="propertyTotalFloors"
                    type="number"
                    min="1"
                    value={propertyTotalFloors}
                    onChange={(event) => setPropertyTotalFloors(event.target.value)}
                    placeholder="12"
                    required
                  />
                </div>
              </div>

              <MediaPicker
                items={projectMedia}
                change={setProjectMedia}
                busy={isCreatingProperty}
                progress={progress}
              />
            </fieldset>
            <DialogFooter className="pt-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsAddPropertyModalOpen(false)}
                disabled={isCreatingProperty}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={isCreatingProperty}>
                {isCreatingProperty ? 'Adding...' : 'Add Property'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={isAddUnitModalOpen}
        onOpenChange={(open) => !open && !isCreatingUnit && setIsAddUnitModalOpen(false)}
      >
        <DialogContent className="sm:max-w-[560px] w-[calc(100vw-2rem)] max-h-[90dvh] overflow-y-auto p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle>Add Property Unit</DialogTitle>
            <DialogDescription>
              Create a new available unit under a selected project and tower.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreateUnit} className="min-w-0 space-y-4">
            <fieldset disabled={isCreatingUnit} className="min-w-0 space-y-4">
              {editableProjects.has(addProjectId) && (
                <label className="flex items-center gap-2 text-xs">
                  <input type="checkbox" name="locate" /> Set map location after adding this unit
                </label>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs">Project</Label>
                  <Select
                    value={addProjectId}
                    onValueChange={(val) => val && handleAddProjectChange(val)}
                  >
                    <SelectTrigger className="w-full bg-muted/30">
                      <span className="truncate text-left">{getProjectName(addProjectId)}</span>
                    </SelectTrigger>
                    <SelectContent>
                      {projects
                        .filter((p) => !createClient() || editableProjects.has(p.id))
                        .map((project) => (
                          <SelectItem key={project.id} value={project.id}>
                            {project.name}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs">Building / Tower</Label>
                  <Select
                    value={addBuildingId}
                    onValueChange={(val) => {
                      if (val) setAddBuildingId(val);
                    }}
                  >
                    <SelectTrigger className="w-full bg-muted/30">
                      <span className="truncate text-left">
                        {addUnitBuildings.find((building) => building.id === addBuildingId)?.name ||
                          'Select building'}
                      </span>
                    </SelectTrigger>
                    <SelectContent>
                      {addUnitBuildings.map((building) => (
                        <SelectItem key={building.id} value={building.id}>
                          {building.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="unitNumber" className="text-xs">
                    Unit Number
                  </Label>
                  <Input
                    id="unitNumber"
                    value={unitNumber}
                    onChange={(event) => setUnitNumber(event.target.value)}
                    placeholder="A-501"
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs">Unit Type</Label>
                  <Select
                    value={unitType}
                    onValueChange={(val) => {
                      if (val) setUnitType(val as UnitType);
                    }}
                  >
                    <SelectTrigger className="w-full bg-muted/30">
                      <span className="truncate text-left">{unitType}</span>
                    </SelectTrigger>
                    <SelectContent>
                      {['1BHK', '2BHK', '3BHK', '4BHK', 'Penthouse', 'Studio', 'Villa'].map(
                        (type) => (
                          <SelectItem key={type} value={type}>
                            {type}
                          </SelectItem>
                        ),
                      )}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="unitFloor" className="text-xs">
                    Floor
                  </Label>
                  <Input
                    id="unitFloor"
                    type="number"
                    min="1"
                    value={unitFloor}
                    onChange={(event) => setUnitFloor(event.target.value)}
                    placeholder="5"
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="unitArea" className="text-xs">
                    Area Sqft
                  </Label>
                  <Input
                    id="unitArea"
                    type="number"
                    min="1"
                    value={unitArea}
                    onChange={(event) => setUnitArea(event.target.value)}
                    placeholder="1250"
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="unitPrice" className="text-xs">
                    Price
                  </Label>
                  <Input
                    id="unitPrice"
                    type="number"
                    min="1"
                    value={unitPrice}
                    onChange={(event) => setUnitPrice(event.target.value)}
                    placeholder="450000"
                    required
                  />
                </div>
              </div>

              <MediaPicker
                items={media}
                change={setMedia}
                busy={isCreatingUnit}
                progress={progress}
              />
            </fieldset>
            <DialogFooter className="pt-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsAddUnitModalOpen(false)}
                disabled={isCreatingUnit}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={isCreatingUnit || !addBuildingId}>
                {isCreatingUnit ? 'Adding...' : 'Add Unit'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </DashboardShell>
  );
}

export default function PropertiesPage() {
  return (
    <Suspense
      fallback={
        <div className="p-12 text-center text-xs text-muted-foreground">Loading Properties...</div>
      }
    >
      <PropertiesContent />
    </Suspense>
  );
}
